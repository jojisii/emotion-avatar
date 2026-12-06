import json
import hashlib

import pandas as pd
from sklearn.model_selection import train_test_split

from .common import ROOT, DATA, CLASSES, SEED, clean_text, light_clean, fingerprint


def prepare_frame(df):
    if df[['text', 'emotion']].isna().any().any():
        raise ValueError('В исходных данных есть пропуски текста или эмоции')
    if not df.emotion.isin(CLASSES).all():
        raise ValueError('Неизвестная эмоция в исходных данных')
    df = df.copy()
    df['raw_text'] = df.text
    df['text'] = df.text.map(light_clean)
    df['clean_text'] = df.raw_text.map(clean_text)
    df = df[df.clean_text.ne('')].copy()
    # Один и тот же нормализованный текст с разными метками не выбираем произвольно.
    conflicts = df.groupby('clean_text').emotion.nunique()
    if (conflicts > 1).any():
        raise ValueError('Противоречивые метки у дубликатов: требуется ручной разбор')
    df = df.drop_duplicates('clean_text').copy()
    df['label'] = df.emotion.map({c: i for i, c in enumerate(CLASSES)})
    return df


def prepare():
    source_train = pd.read_csv(ROOT / 'data/train.csv')
    source_test = pd.read_csv(ROOT / 'data/test.csv')
    # Каждая часть очищается отдельно: метки test не влияют на состав train.
    ambiguous_parts = []
    valid_parts = []
    for source_name, source in [('train', source_train), ('test', source_test)]:
        keyed = source.assign(clean_text=source.text.map(clean_text))
        counts = keyed.groupby('clean_text').emotion.nunique()
        ambiguous_keys = set(counts[counts > 1].index)
        ambiguous_parts.append(keyed[keyed.clean_text.isin(ambiguous_keys)].assign(source_split=source_name))
        valid_parts.append(prepare_frame(source[~keyed.clean_text.isin(ambiguous_keys)]))
    ambiguous = pd.concat(ambiguous_parts, ignore_index=True)
    train, test = valid_parts
    overlap = test.clean_text.isin(set(train.clean_text))
    removed = int(overlap.sum())
    test = test[~overlap].copy()
    fit, validation = train_test_split(train, test_size=.1, random_state=SEED, stratify=train.label)
    frames = {s: df.reset_index(drop=True) for s, df in [('train', fit), ('validation', validation), ('test', test)]}
    for df in frames.values():
        df.insert(0, 'sample_id', df.raw_text.map(lambda t: hashlib.sha256(t.encode()).hexdigest()))
    DATA.mkdir(parents=True, exist_ok=True)
    ambiguous.to_csv(DATA / 'excluded_ambiguous.csv', index=False)
    for name, df in frames.items():
        df.to_csv(DATA / f'{name}.csv', index=False)
    manifest = {
        'protocol': 'unified-v1', 'seed': SEED, 'validation_fraction': .1,
        'classes': CLASSES, 'fingerprint': fingerprint(frames),
        'source_sha256': {name: hashlib.sha256((ROOT / 'data' / f'{name}.csv').read_bytes()).hexdigest() for name in ['train', 'test']},
        'source_sizes': {'train': len(source_train), 'test': len(source_test)},
        'test_overlap_removed_after_deduplication': removed,
        'ambiguous_after_cleaning_removed': len(ambiguous),
        'splits': {s: {'size': len(df), 'classes': df.emotion.value_counts().to_dict()} for s, df in frames.items()},
        'policy': 'Официальный test; неоднозначные после очистки группы исключаются внутри каждой части отдельно; дедупликация по clean_text, удаление пересечений с train; validation только из train. Все модели обучаются на train и оцениваются на одинаковом test.',
    }
    (DATA / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(manifest, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    prepare()
