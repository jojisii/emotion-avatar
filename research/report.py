"""Читаемый отчёт из артефактов текущего эксперимента."""
import json
import pandas as pd
import matplotlib.pyplot as plt
from .common import ROOT, DATA, RESULTS, MODEL_SPECS, PLOTS, CLASSES, model_dir


def write_report():
    manifest = json.loads((DATA / 'manifest.json').read_text())
    results = pd.read_csv(RESULTS)
    calibration = json.loads((ROOT / 'emotion_calibration.json').read_text())
    train = pd.concat([pd.read_csv(DATA / 'train.csv'), pd.read_csv(DATA / 'validation.csv')])
    lengths = train.raw_text.str.split().str.len()
    PLOTS.mkdir(parents=True, exist_ok=True)
    train.emotion.value_counts().plot(kind='bar')
    plt.title('Распределение классов: train + validation после очистки')
    plt.ylabel('Количество примеров')
    plt.tight_layout()
    plt.savefig(PLOTS / 'class_distribution.png')
    plt.close()
    lengths.plot(kind='hist', bins=30)
    plt.title('Длина исходных текстов: train + validation после очистки')
    plt.xlabel('Количество слов')
    plt.tight_layout()
    plt.savefig(PLOTS / 'text_length.png')
    plt.close()
    lines = ['# Результаты классификации эмоций на CEDR', '',
             'Таблица содержит результаты на едином разбиении. Результаты предыдущих экспериментов хранятся отдельно в `data/legacy/results.csv`.', '',
             f"Train: {manifest['splits']['train']['size']}; validation: {manifest['splits']['validation']['size']}; test: {manifest['splits']['test']['size']}.",
             f"Отпечаток данных: `{manifest['fingerprint']}`.", '',
             '| Модель | Accuracy | Macro-F1 |', '|---|---:|---:|']
    for row in results.itertuples():
        lines.append(f'| {row.model} | {row.accuracy:.4f} | {row.macro_f1:.4f} |')
    lines += ['', '## Подготовленные данные', '',
              f"Исключено неоднозначных после очистки строк: {manifest['ambiguous_after_cleaning_removed']}. Удалено пересечений test с train после дедупликации: {manifest['test_overlap_removed_after_deduplication']}.",
              f"Длина текстов train + validation в словах: медиана {lengths.median():.0f}, среднее {lengths.mean():.1f}, минимум {lengths.min()}, максимум {lengths.max()}.",
              '', '| Класс | Train | Validation | Test |', '|---|---:|---:|---:|']
    for emotion in CLASSES:
        counts = [manifest['splits'][split]['classes'][emotion] for split in ['train', 'validation', 'test']]
        lines.append(f'| {emotion} | {counts[0]} | {counts[1]} | {counts[2]} |')
    lines += ['', 'Параметры SVM выбирались кросс-валидацией внутри train. Эпоха BERT, порог и веса ансамбля выбирались только по validation. Test не использовался для выбора весов.', '',
              '## Реализация эксперимента', '',
              '| Этап | Компонент проекта |', '|---|---|',
              '| Загрузка CEDR | `01_data.py` |',
              '| Очистка, дедупликация и разбиение | `02_preprocess.py`, `research/prepare.py` |',
              '| Классические модели | `03_baseline.py`, `04_models.py`, `research/classical.py` |',
              '| Дообучение RuBERT | `05_bert.py`, `05b_bert_v2.py`, `research/bert.py` |',
              '| Выбор порога и оценка ансамбля | `08_calibrate.py`, `07_ensemble.py`, `research/inference.py` |', '',
              '## Обучение BERT', '', '| Вариант | Лучшая эпоха | Validation macro-F1 |', '|---|---:|---:|']
    for key in MODEL_SPECS:
        meta = json.loads((model_dir(key) / 'experiment.json').read_text())
        best = max(meta['history'], key=lambda row: row['val_macro_f1'])
        lines.append(f"| {key} | {best['epoch']} | {best['val_macro_f1']:.4f} |")
    lines += ['', '## Правило API', '', f"Порог: {calibration['threshold']}; validation macro-F1: {calibration['validation_macro_f1']:.4f}.",
              f"Веса: `{json.dumps(calibration['class_weights'], ensure_ascii=False)}`.", '',
              'Отдельная строка «Ансамбль (правило API)» использует то же разбиение длинных текстов, веса классов и порог, что сервис. Подстройка весов — это оптимизация решения, а не статистическая калибровка вероятностей.', '',
              '## Артефакты и ограничения', '',
              '- Матрицы ошибок, отчёты по классам и графики обучения: `plots/research/`.',
              '- Предсказания с исходными текстами для анализа ошибок: `data/predictions/`.',
              '- Параметры и история обучения: `artifacts/models/*/experiment.json`.',
              '- Классические модели используют очищенный текст, BERT tiny/base — текст с пунктуацией; это сравнение полных пайплайнов. Разницу между архитектурой и предобработкой отдельно показывает tiny-clean.',
              '- Разбиение стратифицировано с seed=42. Один запуск не оценивает разброс качества по случайным инициализациям.',
              '- Test уже изучался в прежних экспериментах. Для независимого подтверждения после изменений требуется ранее не использованный корпус.',
              '- Опрос оценивает голос вместе с лицом при заранее заданной эмоции; метрики классификации и оценки опроса отвечают на разные вопросы.', '']
    (ROOT / 'RESULTS.md').write_text('\n'.join(lines), encoding='utf-8')
