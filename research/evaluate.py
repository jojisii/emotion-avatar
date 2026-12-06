import json
import time

import matplotlib.pyplot as plt
import numpy as np
import torch
from transformers import AutoTokenizer, AutoModelForSequenceClassification
from sklearn.metrics import accuracy_score, f1_score, classification_report, ConfusionMatrixDisplay

from .bert import device
from .common import CLASSES, MODEL_SPECS, PLOTS, ROOT, check_model, model_dir, load_splits, save_results
from .inference import probabilities, decide


def collect(split, keys=('tiny-clean', 'tiny', 'base')):
    frames = load_splits()
    df = frames[split]
    result, times = {}, {}
    for key in keys:
        path = model_dir(key)
        check_model(path)
        tokenizer = AutoTokenizer.from_pretrained(path)
        model = AutoModelForSequenceClassification.from_pretrained(path).to(device()).eval()
        start = time.perf_counter()
        result[key] = probabilities(tokenizer, model, df[MODEL_SPECS[key]['column']].tolist())
        times[key] = time.perf_counter() - start
        del model
    if 'base' in result and 'tiny' in result:
        result['ensemble'] = (result['base'] + result['tiny']) / 2
        times['ensemble'] = times['base'] + times['tiny']
    return df, result, times


def bootstrap_f1(y, pred, repeats=1000):
    """ДИ метрики по зафиксированным предсказаниям, без подбора модели."""
    y, pred = np.asarray(y), np.asarray(pred)
    rng = np.random.default_rng(42)
    scores = []
    for _ in range(repeats):
        indices = rng.integers(0, len(y), len(y))
        matrix = np.bincount(y[indices] * 6 + pred[indices], minlength=36).reshape(6, 6)
        denominator = matrix.sum(0) + matrix.sum(1)
        scores.append(np.divide(2 * matrix.diagonal(), denominator, out=np.zeros(6), where=denominator > 0).mean())
    return np.percentile(scores, [2.5, 97.5]).tolist()


def report(name, key, df, pred, **extra):
    PLOTS.mkdir(parents=True, exist_ok=True)
    (PLOTS / f'{key}_report.txt').write_text(classification_report(df.label, pred, labels=range(6), target_names=CLASSES, digits=4, zero_division=0))
    ConfusionMatrixDisplay.from_predictions(df.label, pred, labels=range(6), display_labels=CLASSES, xticks_rotation=45)
    plt.title(name)
    plt.tight_layout()
    plt.savefig(PLOTS / f'cm_{key}.png')
    plt.close()
    predictions = ROOT / 'data/predictions'
    predictions.mkdir(exist_ok=True)
    errors = df[['sample_id', 'raw_text', 'emotion', 'label']].copy()
    errors['prediction'] = [CLASSES[i] for i in pred]
    errors.to_csv(predictions / f'{key}.csv', index=False)
    low, high = bootstrap_f1(df.label, pred)
    return dict(model=name, macro_f1_ci_low=low, macro_f1_ci_high=high, accuracy=accuracy_score(df.label, pred), macro_f1=f1_score(df.label, pred, average='macro'), test_size=len(df), **extra)


def evaluate():
    df, probs, times = collect('test')
    rows = []
    for key, p in probs.items():
        if key == 'ensemble':
            name, seconds = 'Ансамбль rubert-base + rubert-tiny2 (без порога)', None
        else:
            name = {'tiny-clean': 'rubert-tiny2 (очищенный текст)', 'tiny': 'rubert-tiny2 (пунктуация)', 'base': 'rubert-base (пунктуация)'}[key]
            metadata = json.loads((model_dir(key) / 'experiment.json').read_text())
            seconds = metadata['train_seconds']
            history = metadata['history']
            fig, axes = plt.subplots(1, 2, figsize=(9, 3))
            axes[0].plot([r['epoch'] for r in history], [r['train_loss'] for r in history], marker='o')
            axes[0].set_title('Train loss')
            axes[1].plot([r['epoch'] for r in history], [r['val_macro_f1'] for r in history], marker='o')
            axes[1].set_title('Validation macro-F1')
            fig.tight_layout()
            PLOTS.mkdir(parents=True, exist_ok=True)
            fig.savefig(PLOTS / f'training_{key}.png')
            plt.close(fig)
        rows.append(report(name, key, df, p.argmax(1), train_seconds=seconds, predict_seconds=times[key]))
    calibration = ROOT / 'emotion_calibration.json'
    if calibration.exists():
        config = json.loads(calibration.read_text())
        from .common import dataset_id
        if config.get('dataset_id') == dataset_id():
            pred = decide(probs['ensemble'], [config['class_weights'][c] for c in CLASSES], config['threshold'])
            rows.append(report('Ансамбль (правило API)', 'ensemble_api', df, pred, predict_seconds=times['ensemble']))
    result = save_results(rows)
    result.sort_values('macro_f1').plot(x='model', y='macro_f1', kind='barh', legend=False, figsize=(11, 7))
    plt.xlabel('macro-F1 на едином тесте')
    plt.tight_layout()
    plt.savefig(PLOTS / 'final_comparison.png')
    plt.close()
    print(result.to_string(index=False))
    from .report import write_report
    write_report()
