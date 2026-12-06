import base64
import io
import tempfile
import time
import unittest
import wave
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

import accounts
from desktop.account_import import import_accounts
from tts.types import TTSResult


def recording():
    buffer = io.BytesIO()
    with wave.open(buffer, 'wb') as audio:
        audio.setparams((1, 2, 24_000, 0, 'NONE', 'not compressed'))
        audio.writeframes((b'\xe8\x03\x18\xfc' * 12_000) * 4)
    return buffer.getvalue()


class AccountTests(unittest.TestCase):
    def setUp(self):
        import emotion_api
        self.api = emotion_api
        folder = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.object(accounts, 'DB_FILE', Path(folder) / 'private' / 'accounts.sqlite3'))
        self.alice = TestClient(emotion_api.app)
        self.bob = TestClient(emotion_api.app)
        self.password = {'username': 'alice', 'password': 'a long test password'}
        response = self.alice.post('/account/register', json=self.password)
        self.assertEqual(response.status_code, 201)
        self.assertIn('httponly', response.headers['set-cookie'].lower())
        self.assertEqual(self.bob.post('/account/register', json={**self.password, 'username': 'bob'}).status_code, 201)

    def test_import_preserves_old_login_chat_and_voice_without_overwriting_local_account(self):
        source = accounts.DB_FILE
        chat = self.alice.post('/account/chats').json()
        messages = [{'role': 'user', 'content': 'Старое сообщение'}]
        self.assertEqual(self.alice.put('/account/chats/' + chat['id'], json={'messages': messages, 'revision': 0}).status_code, 200)
        voice = {'transcript': 'Проверка голоса.', 'audio': base64.b64encode(recording()).decode()}
        self.assertEqual(self.alice.put('/account/voice', json=voice).status_code, 200)
        local = source.with_name('desktop.sqlite3')
        with patch.object(accounts, 'DB_FILE', local):
            self.assertEqual(self.bob.post('/account/register', json={**self.password, 'username': 'bob', 'password': 'local test password'}).status_code, 201)
            self.assertEqual(import_accounts(source, local, only_if_empty=True), (0, 0))
            self.assertEqual(import_accounts(source, local), (1, 1))
            self.assertEqual(import_accounts(source, local), (0, 2))
            self.assertEqual(self.alice.get('/account').json()['username'], None)
            response = self.alice.post('/account/login', json=self.password)
            self.assertEqual(response.status_code, 200)
            self.assertTrue(response.json()['has_voice'])
            self.assertEqual(self.alice.get('/account/chats/' + chat['id']).json()['messages'], messages)
            self.assertEqual(self.bob.post('/account/login', json={**self.password, 'username': 'bob', 'password': 'local test password'}).status_code, 200)

    def test_chat_survives_login_is_isolated_and_can_be_deleted(self):
        thread = self.alice.post('/account/chats').json()
        path = '/account/chats/' + thread['id']
        messages = [{'role': 'user', 'content': 'Привет!'}, {'role': 'assistant', 'content': 'Здравствуйте!'}]
        self.assertEqual(self.alice.put(path, json={'messages': messages, 'revision': 0}).status_code, 200)
        self.assertEqual(self.alice.put(path, json={'messages': [], 'revision': 0}).status_code, 409)
        self.assertEqual(self.bob.get('/account/chats').json(), [])
        self.assertEqual(self.bob.get(path).status_code, 404)
        self.bob.delete(path)
        self.assertEqual(self.alice.post('/account/logout').status_code, 200)
        self.assertEqual(self.alice.get(path).status_code, 401)
        self.assertEqual(self.alice.post('/account/login', json=self.password).status_code, 200)
        self.assertEqual(self.alice.get(path).json()['messages'], messages)
        self.assertEqual(self.alice.delete(path).status_code, 204)
        self.assertEqual(self.alice.get(path).status_code, 404)

    def test_inactive_chat_expires_and_opened_chat_survives_cleanup(self):
        expired = self.alice.post('/account/chats').json()['id']
        active = self.alice.post('/account/chats').json()['id']
        moment = time.time()
        with accounts.database() as db:
            db.execute('UPDATE chats SET touched = ? WHERE id = ?', (moment - accounts.CHAT_TTL - 60, expired))
            db.execute('UPDATE chats SET touched = ? WHERE id = ?', (moment - accounts.CHAT_TTL + 60, active))
        self.assertEqual(self.alice.get('/account/chats/' + expired).status_code, 404)
        self.assertEqual(self.alice.get('/account/chats/' + active).status_code, 200)
        accounts.remove_expired()
        with accounts.database() as db:
            self.assertEqual([row['id'] for row in db.execute('SELECT id FROM chats')], [active])

    def test_returning_to_account_renews_a_recent_session(self):
        token = accounts.token_hash(self.alice.cookies.get(accounts.COOKIE))
        with accounts.database() as db:
            db.execute('UPDATE sessions SET expires = ? WHERE token = ?', (time.time() + 60, token))
        response = self.alice.get('/account')
        self.assertEqual(response.json()['username'], 'alice')
        self.assertIn(f'Max-Age={accounts.SESSION_TTL}', response.headers['set-cookie'])
        with accounts.database() as db:
            db.execute('UPDATE sessions SET expires = ? WHERE token = ?', (time.time() - 60, token))
        self.assertIsNone(self.alice.get('/account').json()['username'])

    def test_saved_voice_is_private_and_used_after_login(self):
        wav = recording()
        voice = {'transcript': 'Проверка голоса.', 'audio': base64.b64encode(wav).decode()}
        self.assertEqual(self.alice.put('/account/voice', json={**voice, 'audio': 'broken'}).status_code, 400)
        self.assertEqual(self.alice.put('/account/voice', json=voice).status_code, 200)
        self.assertEqual(self.alice.post('/account/logout').status_code, 200)
        self.assertTrue(self.alice.post('/account/login', json=self.password).json()['has_voice'])
        self.assertFalse(self.bob.get('/account').json()['has_voice'])
        body = {'text': 'Ура!', 'emotion': 'joy'}
        self.assertEqual(self.bob.post('/account/speak', json=body).status_code, 409)
        self.assertEqual(self.alice.post('/account/speak', json=body, headers={'Origin': 'http://other.test'}).status_code, 403)

        def fake_f5(text, emotion, path, *, nfe_step, reference):
            self.assertEqual((text, emotion, reference.wav, reference.transcript),
                             ('Ура!', 'joy', wav, voice['transcript']))
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(wav)
            return TTSResult(str(path), 'f5', emotion, 'personal', text, 4)

        with patch.object(self.api, 'synthesize_f5', side_effect=fake_f5):
            rendered = self.alice.post('/account/speak', json=body)
        self.assertEqual(rendered.status_code, 200, rendered.text)
        url = rendered.json()['audio_url']
        self.assertEqual(self.bob.get(url).status_code, 404)
        self.assertEqual(self.alice.get(url).content, wav)
        self.assertEqual(self.alice.get('/audio/' + url.rsplit('/', 1)[-1]).status_code, 404)
