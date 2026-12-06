import time

import joblib
import matplotlib.pyplot as plt
import numpy as np
from sklearn.dummy import DummyClassifier
from sklearn.ensemble import RandomForestClassifier, HistGradientBoostingClassifier
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, f1_score, classification_report, ConfusionMatrixDisplay
from sklearn.model_selection import GridSearchCV, StratifiedKFold
from sklearn.naive_bayes import ComplementNB
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import FunctionTransformer
from sklearn.svm import LinearSVC
from sklearn.tree import DecisionTreeClassifier

from .common import ROOT, CLASSES, PLOTS, SEED, load_splits, save_results, dataset_id


def dense(x):
    return x.toarray()


def run(stage, only=None):
    experiment_id = dataset_id()
    data = load_splits()
    train, test = data['train'], data['test']
    if stage == 'baseline':
        models = [('Всегда no_emotion', DummyClassifier(strategy='constant', constant=0)),
                  ('LogReg + TF-IDF', LogisticRegression(max_iter=1000, class_weight='balanced', random_state=SEED))]
    elif stage == 'models':
        models = [('Naive Bayes (Complement)', ComplementNB()), ('Linear SVM', LinearSVC(class_weight='balanced', random_state=SEED)),
                  ('Decision Tree', DecisionTreeClassifier(class_weight='balanced', random_state=SEED)),
                  ('Random Forest', RandomForestClassifier(n_estimators=200, class_weight='balanced', n_jobs=2, random_state=SEED)),
                  ('Gradient Boosting (Hist)', HistGradientBoostingClassifier(max_iter=100, class_weight='balanced', random_state=SEED))]
    else:
        models = [('Linear SVM (GridSearchCV)', LinearSVC(class_weight='balanced', random_state=SEED))]
    if only is not None:
        models = [(title, model) for title, model in models if title == only]
    rows = []
    PLOTS.mkdir(parents=True, exist_ok=True)
    out = ROOT / 'artifacts/classical'
    out.mkdir(parents=True, exist_ok=True)
    for title, estimator in models:
        vectorizer = TfidfVectorizer(ngram_range=(1, 2), min_df=2, max_features=50000)
        steps = [('tfidf', vectorizer)]
        if isinstance(estimator, HistGradientBoostingClassifier):
            steps = [('tfidf', TfidfVectorizer(min_df=2, max_features=3000)), ('dense', FunctionTransformer(dense, accept_sparse=True))]
        pipe = Pipeline(steps + [('clf', estimator)])
        if stage == 'tune':
            pipe = GridSearchCV(pipe, {'tfidf__ngram_range': [(1, 1), (1, 2)], 'tfidf__min_df': [1, 2], 'clf__C': [.1, .3, 1, 3]},
                                scoring='f1_macro', cv=StratifiedKFold(5, shuffle=True, random_state=SEED), n_jobs=2)
        print('Обучаем:', title, flush=True)
        started = time.perf_counter()
        pipe.fit(train.clean_text, train.label)
        train_seconds = time.perf_counter() - started
        started = time.perf_counter()
        pred = pipe.predict(test.clean_text)
        predict_seconds = time.perf_counter() - started
        row = dict(model=title, accuracy=accuracy_score(test.label, pred), macro_f1=f1_score(test.label, pred, average='macro'),
                   train_accuracy=accuracy_score(train.label, pipe.predict(train.clean_text)), train_seconds=train_seconds,
                   predict_seconds=predict_seconds, test_size=len(test))
        if stage == 'tune':
            row['cv_macro_f1'] = pipe.best_score_
            print('CV:', pipe.best_score_, pipe.best_params_)
        rows.append(row)
        slug = {'Всегда no_emotion': 'dummy', 'LogReg + TF-IDF': 'logreg', 'Linear SVM (GridSearchCV)': 'linear_svm_tuned'}.get(title, title.split(' (')[0].lower().replace(' ', '_'))
        joblib.dump({'pipeline': pipe, 'dataset_id': dataset_id(), 'classes': CLASSES}, out / f'{slug}.joblib')
        (PLOTS / f'{slug}_report.txt').write_text(classification_report(test.label, pred, labels=range(6), target_names=CLASSES, digits=4, zero_division=0))
        ConfusionMatrixDisplay.from_predictions(test.label, pred, labels=range(6), display_labels=CLASSES, xticks_rotation=45)
        plt.title(title)
        plt.tight_layout()
        plt.savefig(PLOTS / f'cm_{slug}.png')
        plt.close()
        print(row, flush=True)
    result = save_results(rows, expected_dataset_id=experiment_id)
    print(result.to_string(index=False))
