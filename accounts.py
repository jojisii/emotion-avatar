import asyncio
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import sqlite3
import time
from contextlib import asynccontextmanager, contextmanager
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from tts.voice_sample import MAX_ENCODED_WAV, VoiceSample, decode_sample

ROOT = Path(__file__).resolve().parent
DATA_DIR = Path(os.getenv('AVATAR_DATA_DIR') or ROOT / 'data')
DB_FILE = DATA_DIR / 'private' / 'accounts.sqlite3'
COOKIE = 'avatar_session'
CHAT_TTL = 30 * 24 * 3600
SESSION_TTL = 30 * 24 * 3600
AUDIO_TTL = 24 * 3600
router = APIRouter(prefix='/account')
logger = logging.getLogger(__name__)

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, salt BLOB NOT NULL, password BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY, owner INTEGER NOT NULL REFERENCES users(id), expires REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS chats (
    id TEXT PRIMARY KEY, owner INTEGER NOT NULL REFERENCES users(id), title TEXT NOT NULL,
    messages TEXT NOT NULL, touched REAL NOT NULL, revision INTEGER NOT NULL DEFAULT 0,
    truncated INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS chats_owner_touched ON chats(owner, touched);
CREATE INDEX IF NOT EXISTS chats_expiry ON chats(touched);
CREATE TABLE IF NOT EXISTS voices (
    owner INTEGER PRIMARY KEY REFERENCES users(id), wav BLOB NOT NULL, transcript TEXT NOT NULL
);
"""


@contextmanager
def database():
    DB_FILE.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    connection = sqlite3.connect(DB_FILE, timeout=5)
    connection.row_factory = sqlite3.Row
    try:
        connection.execute('PRAGMA foreign_keys = ON')
        connection.execute('PRAGMA secure_delete = ON')
        connection.executescript(SCHEMA)
        with connection:
            yield connection
    finally:
        connection.close()


def audio_directory(user_id):
    return DB_FILE.parent / 'audio' / str(user_id)


def remove_expired():
    now = time.time()
    with database() as db:
        db.execute('DELETE FROM chats WHERE touched <= ?', (now - CHAT_TTL,))
        db.execute('DELETE FROM sessions WHERE expires <= ?', (now,))
    for path in (DB_FILE.parent / 'audio').glob('*/*.wav'):
        try:
            if path.stat().st_mtime < now - AUDIO_TTL:
                path.unlink(missing_ok=True)
        except FileNotFoundError:
            pass


@asynccontextmanager
async def account_lifespan(_app):
    await run_in_threadpool(remove_expired)

    async def cleanup():
        while True:
            await asyncio.sleep(3600)
            try:
                await run_in_threadpool(remove_expired)
            except (OSError, sqlite3.Error):
                logger.exception('Could not clean up expired account data')

    task = asyncio.create_task(cleanup())
    try:
        yield
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)


def same_origin(request):
    origin = request.headers.get('origin')
    if request.headers.get('sec-fetch-site') == 'cross-site' or (
        origin and (urlsplit(origin).netloc != request.url.netloc or urlsplit(origin).scheme != request.url.scheme)
    ):
        raise HTTPException(403, 'Откройте приложение напрямую, чтобы изменить данные аккаунта.')


def token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def user_id(request, *, required=True):
    token = request.cookies.get(COOKIE, '')
    if token and len(token) <= 128:
        with database() as db:
            row = db.execute('SELECT owner FROM sessions WHERE token = ? AND expires > ?',
                             (token_hash(token), time.time())).fetchone()
        if row:
            return row['owner']
    if required:
        raise HTTPException(401, 'Войдите в аккаунт.')


class Credentials(BaseModel):
    username: str = Field(min_length=3, max_length=32, pattern=r'^[A-Za-z0-9._-]+$')
    password: str = Field(min_length=8, max_length=128)


def password_hash(password, salt):
    return hashlib.pbkdf2_hmac('sha256', password.encode(), salt, 600_000)


def set_session_cookie(request, response, token):
    response.set_cookie(COOKIE, token, max_age=SESSION_TTL, httponly=True,
                        secure=request.url.scheme == 'https', samesite='strict')
    response.headers['Cache-Control'] = 'no-store'


def session_response(db, request, response, owner):
    if old_token := request.cookies.get(COOKIE):
        db.execute('DELETE FROM sessions WHERE token = ?', (token_hash(old_token),))
    token = secrets.token_urlsafe(32)
    db.execute('INSERT INTO sessions VALUES (?, ?, ?)', (token_hash(token), owner, time.time() + SESSION_TTL))
    set_session_cookie(request, response, token)


@router.post('/register', status_code=201)
def register(data: Credentials, request: Request, response: Response):
    same_origin(request)
    salt = secrets.token_bytes(16)
    password = password_hash(data.password, salt)
    username = data.username.lower()
    with database() as db:
        try:
            cursor = db.execute('INSERT INTO users(username, salt, password) VALUES (?, ?, ?)',
                                (username, salt, password))
        except sqlite3.IntegrityError as error:
            raise HTTPException(409, 'Этот логин уже занят.') from error
        session_response(db, request, response, cursor.lastrowid)
    return {'username': username, 'has_voice': False}


@router.post('/login')
def login(data: Credentials, request: Request, response: Response):
    same_origin(request)
    with database() as db:
        row = db.execute('SELECT * FROM users WHERE username = ?', (data.username.lower(),)).fetchone()
        digest = password_hash(data.password, row['salt'] if row else bytes(16))
        if not row or not hmac.compare_digest(digest, row['password']):
            raise HTTPException(401, 'Неверный логин или пароль.')
        session_response(db, request, response, row['id'])
        voice = db.execute('SELECT 1 FROM voices WHERE owner = ?', (row['id'],)).fetchone()
    return {'username': row['username'], 'has_voice': bool(voice)}


@router.post('/logout')
def logout(request: Request, response: Response):
    same_origin(request)
    if token := request.cookies.get(COOKIE):
        with database() as db:
            db.execute('DELETE FROM sessions WHERE token = ?', (token_hash(token),))
    response.delete_cookie(COOKIE, secure=request.url.scheme == 'https', httponly=True, samesite='strict')
    response.headers['Cache-Control'] = 'no-store'
    return {'username': None, 'has_voice': False}


@router.get('')
def account(request: Request, response: Response):
    response.headers['Cache-Control'] = 'no-store'
    owner = user_id(request, required=False)
    if owner is None:
        return {'username': None, 'has_voice': False}
    token = request.cookies[COOKIE]
    now = time.time()
    with database() as db:
        renewed = db.execute('UPDATE sessions SET expires = ? WHERE token = ? AND expires > ?',
                             (now + SESSION_TTL, token_hash(token), now)).rowcount
        if not renewed:
            return {'username': None, 'has_voice': False}
        row = db.execute('SELECT username, EXISTS(SELECT 1 FROM voices WHERE owner = users.id) AS has_voice '
                         'FROM users WHERE id = ?', (owner,)).fetchone()
    set_session_cookie(request, response, token)
    return {'username': row['username'], 'has_voice': bool(row['has_voice'])}


class Message(BaseModel):
    role: Literal['user', 'assistant']
    content: str = Field(min_length=1, max_length=20_000)


class ChatUpdate(BaseModel):
    messages: list[Message] = Field(max_length=1000)
    revision: int = Field(ge=0)
    truncated: bool = False


@router.get('/chats')
def chats(request: Request, response: Response):
    owner = user_id(request)
    response.headers['Cache-Control'] = 'no-store'
    with database() as db:
        rows = db.execute('SELECT id, title FROM chats WHERE owner = ? AND touched > ? ORDER BY touched DESC',
                          (owner, time.time() - CHAT_TTL)).fetchall()
    return [dict(row) for row in rows]


@router.post('/chats', status_code=201)
def new_chat(request: Request, response: Response):
    same_origin(request)
    owner = user_id(request)
    response.headers['Cache-Control'] = 'no-store'
    chat_id = secrets.token_hex(16)
    title = 'Новый диалог'
    with database() as db:
        db.execute('INSERT INTO chats(id, owner, title, messages, touched) VALUES (?, ?, ?, ?, ?)',
                   (chat_id, owner, title, '[]', time.time()))
    return {'id': chat_id, 'title': title, 'messages': [], 'revision': 0, 'truncated': False}


@router.get('/chats/{chat_id}')
def chat(chat_id: str, request: Request, response: Response):
    owner = user_id(request)
    response.headers['Cache-Control'] = 'no-store'
    now = time.time()
    with database() as db:
        row = db.execute('UPDATE chats SET touched = ? WHERE id = ? AND owner = ? AND touched > ? RETURNING *',
                         (now, chat_id, owner, now - CHAT_TTL)).fetchone()
        if not row:
            raise HTTPException(404, 'Диалог не найден.')
    return {'id': chat_id, 'title': row['title'], 'messages': json.loads(row['messages']),
            'revision': row['revision'], 'truncated': bool(row['truncated'])}


@router.put('/chats/{chat_id}')
def save_chat(chat_id: str, data: ChatUpdate, request: Request, response: Response):
    same_origin(request)
    owner = user_id(request)
    response.headers['Cache-Control'] = 'no-store'
    now = time.time()
    title = next((' '.join(item.content.split())[:55] for item in data.messages if item.role == 'user'), '') or 'Новый диалог'
    messages = json.dumps([message.model_dump() for message in data.messages], ensure_ascii=False)
    with database() as db:
        row = db.execute(
            'UPDATE chats SET messages = ?, title = ?, touched = ?, revision = revision + 1, truncated = ? '
            'WHERE id = ? AND owner = ? AND revision = ? AND touched > ? RETURNING revision',
            (messages, title, now, data.truncated, chat_id, owner, data.revision, now - CHAT_TTL),
        ).fetchone()
    if not row:
        raise HTTPException(409, 'Диалог изменён в другой вкладке или удалён. Откройте его заново.')
    return {'id': chat_id, 'title': title, 'revision': row['revision']}


@router.delete('/chats/{chat_id}', status_code=204)
def delete_chat(chat_id: str, request: Request):
    same_origin(request)
    owner = user_id(request)
    with database() as db:
        db.execute('DELETE FROM chats WHERE id = ? AND owner = ?', (chat_id, owner))
    return Response(status_code=204)


class VoiceIn(BaseModel):
    audio: str = Field(max_length=MAX_ENCODED_WAV)
    transcript: str = Field(min_length=3, max_length=500)


@router.put('/voice')
def save_voice(data: VoiceIn, request: Request, response: Response):
    same_origin(request)
    owner = user_id(request)
    response.headers['Cache-Control'] = 'no-store'
    try:
        sample = decode_sample(data.audio, data.transcript)
    except ValueError as error:
        raise HTTPException(400, str(error)) from error
    with database() as db:
        db.execute('INSERT OR REPLACE INTO voices(owner, wav, transcript) VALUES (?, ?, ?)',
                   (owner, sample.wav, sample.transcript))
    return {'has_voice': True}


def saved_voice(owner):
    with database() as db:
        row = db.execute('SELECT wav, transcript FROM voices WHERE owner = ?', (owner,)).fetchone()
    if not row:
        raise HTTPException(409, 'Сначала запишите и сохраните свой голос.')
    return VoiceSample(row['wav'], row['transcript'])


@router.get('/audio/{name}')
def private_audio(name: str, request: Request):
    owner = user_id(request)
    if not re.fullmatch(r'[0-9a-f]{32}\.wav', name):
        raise HTTPException(404, 'Запись не найдена.')
    path = audio_directory(owner) / name
    if not path.is_file():
        raise HTTPException(404, 'Запись не найдена.')
    return FileResponse(path, media_type='audio/wav', headers={'Cache-Control': 'private, no-store'})
