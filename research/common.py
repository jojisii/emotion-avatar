import hashlib
import json
import re
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'data' / 'prepared'
PLOTS = ROOT / 'plots' / 'research'
RESULTS = ROOT / 'data' / 'results.csv'
CLASSES = ['no_emotion', 'joy', 'sadness', 'surprise', 'fear', 'anger']
SEED = 42
MAX_LEN = 64
MODEL_SPECS = {
    'tiny-clean': dict(source='cointegrated/rubert-tiny2', revision='e8ed3b0c8bbf4fb6984c3de043bf7d2f4e5969ae', column='clean_text', epochs=4, batch=32, lr=5e-5),
    'tiny': dict(source='cointegrated/rubert-tiny2', revision='e8ed3b0c8bbf4fb6984c3de043bf7d2f4e5969ae', column='text', epochs=4, batch=32, lr=5e-5),
    'base': dict(source='DeepPavlov/rubert-base-cased', revision='4036cab694767a299f2b9e6492909664d9414229', column='text', epochs=3, batch=16, lr=3e-5),
}
MODEL_DIRS = [ROOT / 'artifacts' / 'models' / key for key in ['base', 'tiny']]


def light_clean(text):
    text = re.sub(r'http\S+|www\.\S+', ' ', str(text))
    text = re.sub(r'@\w+', ' ', text)
    return re.sub(r'\s+', ' ', text).strip()


def clean_text(text):
    text = light_clean(text).lower().replace('ё', 'е')
    return re.sub(r'\s+', ' ', re.sub(r'[^a-zа-я\s]', ' ', text)).strip()


def fingerprint(frames):
    payload = {name: df.to_dict('records') for name, df in frames.items()}
    return hashlib.sha256(json.dumps(payload, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def load_splits():
    frames = {s: pd.read_csv(DATA / f'{s}.csv', keep_default_na=False) for s in ['train', 'validation', 'test']}
    manifest = json.loads((DATA / 'manifest.json').read_text(encoding='utf-8'))
    if fingerprint(frames) != manifest['fingerprint']:
        raise ValueError('Подготовленные данные изменены. Запустите 02_preprocess.py заново.')
    return frames


def dataset_id():
    return json.loads((DATA / 'manifest.json').read_text(encoding='utf-8'))['fingerprint']


def save_results(rows, expected_dataset_id=None):
    """Обновляем только соответствующие модели, не стирая остальные результаты."""
    current = dataset_id()
    if expected_dataset_id is not None and current != expected_dataset_id:
        raise ValueError('Данные изменились во время эксперимента; результаты не сохранены.')
    new = pd.DataFrame([{**row, 'dataset_id': current} for row in rows])
    old = pd.read_csv(RESULTS) if RESULTS.exists() else pd.DataFrame()
    if not old.empty:
        if 'dataset_id' not in old or not old.dataset_id.eq(current).all():
            # Исторические цифры нельзя смешивать с новым протоколом.
            legacy = ROOT / 'data' / 'legacy'
            legacy.mkdir(exist_ok=True)
            dest = legacy / 'results_before_unified_protocol.csv'
            if not dest.exists():
                old.to_csv(dest, index=False)
            old = pd.DataFrame()
    result = pd.concat([old, new], ignore_index=True).drop_duplicates('model', keep='last')
    result = result.sort_values('macro_f1', ascending=False)
    result.to_csv(RESULTS, index=False)
    return result


def model_dir(key):
    return ROOT / 'artifacts' / 'models' / key


def check_model(path):
    path = Path(path)
    metadata = path / 'experiment.json'
    if not (path / 'model.safetensors').is_file():
        raise ValueError(f'Нет весов модели в {path}. Распакуйте emotion-models.zip в папку проекта по инструкции README.md.')
    if not metadata.exists() or json.loads(metadata.read_text(encoding='utf-8'))['dataset_id'] != dataset_id():
        raise ValueError(f'{path}: нет обучения на текущем разбиении. Сначала запустите шаг 05.')
