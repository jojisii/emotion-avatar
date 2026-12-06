# Использованные данные и модели

Классификатор дообучен на русскоязычном корпусе CEDR. Подготовленные разбиения содержат шесть классов, а сообщения с несколькими исходными метками исключены. [Карточка CEDR и описание лицензии Apache 2.0](https://huggingface.co/datasets/sagteam/cedr_v1)

В архиве emotion-models.zip находятся изменённые веса классификатора. Для одной модели исходной точкой служил [RuBERT от DeepPavlov](https://huggingface.co/DeepPavlov/rubert-base-cased), для другой использован [ruBERT-tiny2 от cointegrated](https://huggingface.co/cointegrated/rubert-tiny2). DeepPavlov распространяет RuBERT на условиях Apache 2.0. Карточка ruBERT-tiny2 указывает MIT. Параметры обучения и ревизии исходных моделей записаны в experiment.json рядом с весами. [Описание лицензии моделей DeepPavlov](https://docs.deeppavlov.ai/en/master/features/pretrained_vectors.html)

Gemma загружается самим Ollama. Русский синтез Silero скачивает модель при первой озвучке. Для 3D используется Three.js. Лицензия библиотеки лежит в web/vendor/LICENSE-three.txt. В записанных примерах сравнения есть голоса Edge и Silero. Личные референсы и записи F5 в комплект для проверки не входят.

В настольной сборке используются веса F5-TTS Russian v1 Base v2. SHA-256 локального файла совпадает с опубликованным SHA-256. В карточке модели указана лицензия CC BY-NC 4.0. Для готового голоса настольная сборка использует примеры Silero из проекта. [Карточка модели](https://huggingface.co/Misha24-10/F5-TTS_RUSSIAN), [опубликованные веса](https://huggingface.co/Misha24-10/F5-TTS_RUSSIAN/blob/433e98c/F5TTS_v1_Base_v2/model_last_inference.safetensors).
