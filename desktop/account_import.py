"""Import accounts from another local installation without moving sessions."""
import sqlite3
import uuid
from contextlib import closing


def import_accounts(source, destination, *, only_if_empty=False):
    if source.resolve() == destination.resolve():
        return 0, 0

    with closing(sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True)) as old, closing(
        sqlite3.connect(destination.resolve().as_uri() + "?mode=rw", uri=True)
    ) as new:
        old.execute("BEGIN")
        new.execute("PRAGMA foreign_keys = ON")
        imported = skipped = 0
        with new:
            new.execute("BEGIN IMMEDIATE")
            if only_if_empty and new.execute("SELECT 1 FROM users LIMIT 1").fetchone():
                return 0, 0
            for user_id, username, salt, password in old.execute(
                "SELECT id, username, salt, password FROM users"
            ):
                if new.execute("SELECT 1 FROM users WHERE username = ?", (username,)).fetchone():
                    skipped += 1
                    continue
                owner = new.execute(
                    "INSERT INTO users (username, salt, password) VALUES (?, ?, ?)",
                    (username, salt, password),
                ).lastrowid
                for chat_id, title, messages, touched, revision, truncated in old.execute(
                    "SELECT id, title, messages, touched, revision, truncated FROM chats WHERE owner = ?", (user_id,)
                ):
                    if new.execute("SELECT 1 FROM chats WHERE id = ?", (chat_id,)).fetchone():
                        chat_id = str(uuid.uuid4())
                    new.execute(
                        "INSERT INTO chats (id, owner, title, messages, touched, revision, truncated) "
                        "VALUES (?, ?, ?, ?, ?, ?, ?)",
                        (chat_id, owner, title, messages, touched, revision, truncated),
                    )
                voice = old.execute("SELECT wav, transcript FROM voices WHERE owner = ?", (user_id,)).fetchone()
                if voice:
                    new.execute("INSERT INTO voices (owner, wav, transcript) VALUES (?, ?, ?)", (owner, *voice))
                imported += 1
        return imported, skipped
