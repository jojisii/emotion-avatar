"""Порог и веса ансамбля: подбор только на validation, затем 07_ensemble.py для оценки."""
from research.calibrate import calibrate
if __name__ == '__main__':
    calibrate()
