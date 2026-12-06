"""Шаг 6: SVM GridSearchCV; --evaluate — оценка обученных BERT и ансамбля."""
import argparse
from research.classical import run
if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--evaluate', action='store_true')
    args = parser.parse_args()
    if args.evaluate:
        from research.evaluate import evaluate
        evaluate()
    else:
        run('tune')
print("hhii")