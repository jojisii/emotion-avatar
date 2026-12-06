"""Общая обработка длинных текстов и правило решения для оценки и API."""
import numpy as np
import torch

from .common import CLASSES, MAX_LEN, light_clean


def probabilities(tokenizer, model, texts, batch_size=32):
    prepared = [light_clean(t) for t in texts]
    output = np.zeros((len(texts), len(CLASSES)), dtype=np.float32)
    active = [i for i, text in enumerate(prepared) if text]
    output[:, 0] = 1
    if not active:
        return output
    device = next(model.parameters()).device
    for start in range(0, len(active), batch_size):
        ids = active[start:start + batch_size]
        enc = tokenizer([prepared[i] for i in ids], truncation=True, max_length=MAX_LEN, stride=16,
                        return_overflowing_tokens=True, padding=True, return_tensors='pt')
        mapping = enc.pop('overflow_to_sample_mapping').numpy()
        chunks = []
        with torch.inference_mode():
            for j in range(0, len(mapping), batch_size):
                inputs = {key: value[j:j + batch_size].to(device) for key, value in enc.items()}
                chunks.append(torch.softmax(model(**inputs).logits, dim=1).cpu().numpy())
        probs = np.concatenate(chunks)
        for local, original in enumerate(ids):
            output[original] = probs[mapping == local].mean(axis=0)
    return output


def adjusted_probabilities(probs, weights):
    adjusted = np.asarray(probs) * np.asarray(weights)
    return adjusted / adjusted.sum(axis=-1, keepdims=True)


def decide(probs, weights, threshold):
    adjusted = adjusted_probabilities(probs, weights)
    pred = adjusted.argmax(axis=-1)
    return np.where((pred != 0) & (adjusted.max(axis=-1) < threshold), 0, pred)
