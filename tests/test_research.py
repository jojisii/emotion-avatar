import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
import pandas as pd
import torch

from research.common import CLASSES, load_splits, clean_text
from research.prepare import prepare_frame
from research.inference import decide, probabilities


class DataProtocolTests(unittest.TestCase):
    def test_splits_are_disjoint_and_have_all_classes(self):
        frames = load_splits()
        for name, frame in frames.items():
            self.assertEqual(set(frame.emotion), set(CLASSES), name)
            self.assertFalse(frame.clean_text.duplicated().any(), name)
            self.assertTrue(frame.clean_text.str.len().gt(0).all())
            self.assertEqual(frame.clean_text.tolist(), frame.raw_text.map(clean_text).tolist())
        for left, right in [('train', 'validation'), ('train', 'test'), ('validation', 'test')]:
            self.assertFalse(set(frames[left].clean_text) & set(frames[right].clean_text))
            self.assertFalse(set(frames[left].sample_id) & set(frames[right].sample_id))

    def test_conflicting_duplicates_cannot_choose_first_label(self):
        frame = pd.DataFrame({'text': ['Удивительно!', 'Удивительно :('], 'emotion': ['surprise', 'sadness']})
        with self.assertRaisesRegex(ValueError, 'Противоречивые'):
            prepare_frame(frame)

    def test_missing_input_is_not_converted_to_nan_text(self):
        with self.assertRaisesRegex(ValueError, 'пропуски'):
            prepare_frame(pd.DataFrame({'text': [None], 'emotion': ['joy']}))

    def test_results_update_preserves_other_models(self):
        import research.common as common
        with tempfile.TemporaryDirectory() as tmp:
            result_file = Path(tmp) / 'results.csv'
            with patch.object(common, 'RESULTS', result_file), patch.object(common, 'dataset_id', return_value='same-data'):
                common.save_results([dict(model='SVM', accuracy=.7, macro_f1=.6)])
                common.save_results([dict(model='LogReg', accuracy=.6, macro_f1=.5)])
                common.save_results([dict(model='LogReg', accuracy=.65, macro_f1=.55)])
                rows = pd.read_csv(result_file)
                self.assertEqual(set(rows.model), {'SVM', 'LogReg'})
                self.assertEqual(rows.set_index('model').loc['LogReg', 'macro_f1'], .55)


class InferenceTests(unittest.TestCase):
    def test_threshold_and_weights_are_both_applied(self):
        p = np.array([[.3, .4, .1, .1, .05, .05]])
        self.assertEqual(decide(p, np.ones(6), .5).tolist(), [0])
        self.assertEqual(decide(p, [1, 2, 1, 1, 1, 1], .5).tolist(), [1])

    def test_calibration_selects_configuration_without_test_predictions(self):
        import research.calibrate as calibration
        labels = np.tile(np.arange(6), 4)
        p = np.full((len(labels), 6), .04)
        p[np.arange(len(labels)), labels] = .8
        frame = pd.DataFrame({'label': labels})
        with tempfile.TemporaryDirectory() as tmp, patch.object(calibration, 'ROOT', Path(tmp)), patch.object(calibration, 'dataset_id', return_value='fixture'), patch.object(calibration, 'collect', return_value=(frame, {'ensemble': p}, {})) as collect:
            calibration.calibrate()
            collect.assert_called_once_with('validation', ('base', 'tiny'))
            chosen = json.loads((Path(tmp) / 'emotion_calibration.json').read_text())
            self.assertEqual(chosen['dataset_id'], 'fixture')
            self.assertEqual(chosen['threshold'], 0)
            self.assertNotIn('test_macro_f1', chosen)

    def test_long_text_tail_is_included(self):
        class Tokenizer:
            def __call__(self, texts, **kwargs):
                self.options = kwargs
                return {'input_ids': torch.tensor([[0], [1], [1]]), 'overflow_to_sample_mapping': torch.tensor([0, 0, 0])}
        class Model(torch.nn.Module):
            def __init__(self):
                super().__init__()
                self.anchor = torch.nn.Parameter(torch.zeros(1))
            def forward(self, input_ids):
                logits = torch.full((len(input_ids), 6), -10.)
                logits[torch.arange(len(input_ids)), input_ids[:, 0]] = 10.
                return type('Output', (), {'logits': logits})
        tok = Tokenizer()
        p = probabilities(tok, Model(), ['Начало текста. Эмоция в конце.'])
        self.assertEqual(p.argmax(1).tolist(), [1])
        self.assertTrue(tok.options['return_overflowing_tokens'])


if __name__ == '__main__':
    unittest.main()
