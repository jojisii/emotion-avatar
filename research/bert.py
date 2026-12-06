import argparse
import json
import os
import time

os.environ.setdefault('PYTORCH_ENABLE_MPS_FALLBACK', '1')

import numpy as np
import torch
from torch import nn
from torch.utils.data import Dataset, DataLoader
from transformers import AutoTokenizer, AutoModelForSequenceClassification
import transformers
from sklearn.metrics import accuracy_score, f1_score
from sklearn.utils.class_weight import compute_class_weight

from .common import CLASSES, MODEL_SPECS, MAX_LEN, SEED, model_dir, load_splits, dataset_id
from .inference import probabilities


def device():
    return torch.device('mps' if torch.backends.mps.is_available() else 'cuda' if torch.cuda.is_available() else 'cpu')


class TextDataset(Dataset):
    def __init__(self, tokenizer, texts, labels):
        self.enc = tokenizer(texts.tolist(), truncation=True, padding='max_length', max_length=MAX_LEN, return_tensors='pt')
        self.labels = torch.tensor(labels.to_numpy(), dtype=torch.long)

    def __len__(self):
        return len(self.labels)

    def __getitem__(self, i):
        return {**{k: v[i] for k, v in self.enc.items()}, 'labels': self.labels[i]}


def train(key):
    spec = MODEL_SPECS[key]
    torch.manual_seed(SEED)
    np.random.seed(SEED)
    # Ограничиваем CPU-потоки: на небольших батчах избыточный параллелизм замедляет обучение.
    torch.set_num_threads(int(os.environ.get('TORCH_NUM_THREADS', '4')))
    experiment_id = dataset_id()
    frames = load_splits()
    fit, val = frames['train'], frames['validation']
    tokenizer = AutoTokenizer.from_pretrained(spec['source'], revision=spec['revision'])
    model = AutoModelForSequenceClassification.from_pretrained(spec['source'], revision=spec['revision'], num_labels=6,
                id2label=dict(enumerate(CLASSES)), label2id={c: i for i, c in enumerate(CLASSES)})
    model.to(device())
    loader = DataLoader(TextDataset(tokenizer, fit[spec['column']], fit.label), batch_size=spec['batch'], shuffle=True)
    weights = compute_class_weight('balanced', classes=np.arange(6), y=fit.label)
    criterion = nn.CrossEntropyLoss(weight=torch.tensor(weights, dtype=torch.float32, device=device()))
    optimizer = torch.optim.AdamW(model.parameters(), lr=spec['lr'], weight_decay=.01)
    best_f1, best_state = -1, None
    history = []
    started = time.perf_counter()
    print('Обучение', key, 'на', device(), flush=True)
    for epoch in range(1, spec['epochs'] + 1):
        model.train()
        total_loss = 0
        for step, batch in enumerate(loader, 1):
            labels = batch.pop('labels').to(device())
            optimizer.zero_grad()
            logits = model(**{k: v.to(device()) for k, v in batch.items()}).logits
            loss = criterion(logits, labels)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.)
            optimizer.step()
            total_loss += loss.item()
            if step % 100 == 0:
                print(f"{key}: эпоха {epoch}/{spec['epochs']}, батч {step}/{len(loader)}, loss={total_loss / step:.4f}", flush=True)
        model.eval()
        pred = probabilities(tokenizer, model, val[spec['column']].tolist()).argmax(1)
        score = f1_score(val.label, pred, average='macro')
        history.append(dict(epoch=epoch, train_loss=total_loss / len(loader), val_macro_f1=score, val_accuracy=accuracy_score(val.label, pred)))
        print(key, history[-1], flush=True)
        if score > best_f1:
            best_f1 = score
            best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
    if dataset_id() != experiment_id:
        raise ValueError('Данные изменились во время обучения; запустите эксперимент заново.')
    model.load_state_dict(best_state)
    path = model_dir(key)
    path.mkdir(parents=True, exist_ok=True)
    model.save_pretrained(path)
    tokenizer.save_pretrained(path)
    metadata = dict(dataset_id=experiment_id, key=key, spec=spec, seed=SEED, max_length=MAX_LEN,
                    train_size=len(fit), validation_size=len(val), best_val_macro_f1=best_f1,
                    history=history, train_seconds=time.perf_counter() - started,
                    torch_version=torch.__version__, transformers_version=transformers.__version__,
                    source_revision=spec['revision'], optimizer=dict(name="AdamW", weight_decay=.01, max_grad_norm=1.0))
    (path / 'experiment.json').write_text(json.dumps(metadata, ensure_ascii=False, indent=2))
    print('Сохранено:', path, flush=True)


def main(default=None):
    parser = argparse.ArgumentParser()
    parser.add_argument('--model', choices=MODEL_SPECS, default=default or 'tiny')
    args = parser.parse_args()
    train(args.model)
