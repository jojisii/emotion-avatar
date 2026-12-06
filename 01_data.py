import os
import pandas as pd
import matplotlib.pyplot as plt
from datasets import load_dataset

# создаём папки для данных и графиков
os.makedirs("data", exist_ok=True)
os.makedirs("plots", exist_ok=True)

# загружаем датасет CEDR
ds = load_dataset("sagteam/cedr_v1", "main")
print(ds)
print(ds["train"].features)

# превращаем выборки в таблицы pandas
train_df = pd.DataFrame(ds["train"])
test_df = pd.DataFrame(ds["test"])
print(train_df.head())

# названия эмоций (по номерам меток)
names = ["joy", "sadness", "surprise", "fear", "anger"]


# в датасете у текста может быть несколько меток сразу
# для простоты оставляем только тексты с одной эмоцией или без эмоции
def to_single(labels):
    if len(labels) == 0:
        return "no_emotion"
    if len(labels) == 1:
        return names[labels[0]]
    return None


train_df["emotion"] = train_df["labels"].apply(to_single)
test_df["emotion"] = test_df["labels"].apply(to_single)

# считаем, сколько текстов выбросили
print("Всего в train:", len(train_df))
print("Тексты с несколькими эмоциями (удаляем):", train_df["emotion"].isna().sum())

train_df = train_df.dropna(subset=["emotion"])
test_df = test_df.dropna(subset=["emotion"])

# сколько текстов каждого класса
print(train_df["emotion"].value_counts())

# столбчатая диаграмма классов
counts = train_df["emotion"].value_counts()
counts.plot(kind="bar")
plt.title("Распределение эмоций в обучающей выборке")
plt.xlabel("Эмоция")
plt.ylabel("Количество текстов")
plt.tight_layout()
plt.savefig("plots/class_distribution.png")
plt.show()

# длина текстов в словах
train_df["n_words"] = train_df["text"].str.split().str.len()
print(train_df["n_words"].describe())

train_df["n_words"].plot(kind="hist", bins=30)
plt.title("Длина текстов (в словах)")
plt.xlabel("Количество слов")
plt.ylabel("Количество текстов")
plt.tight_layout()
plt.savefig("plots/text_length.png")
plt.show()

# примеры текстов каждого класса
for emotion in counts.index:
    print("\n---", emotion, "---")
    print(train_df[train_df["emotion"] == emotion]["text"].head(3).to_string())

# сохраняем очищенные данные для следующего шага
train_df[["text", "emotion"]].to_csv("data/train.csv", index=False)
test_df[["text", "emotion"]].to_csv("data/test.csv", index=False)
print("Готово, файлы сохранены в папку data")