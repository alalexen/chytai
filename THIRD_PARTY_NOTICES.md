# Third-Party Notices

This project uses third-party open-source software and pretrained language resources.

## HebPipe

HebPipe provides the Hebrew tokenizer resources and pretrained Hebrew segmentation model used by Hebrew Reader.

- Project: https://github.com/amir-zeldes/HebPipe
- PyPI: https://pypi.org/project/hebpipe/
- Author: Amir Zeldes
- Version used: 4.0.2.0
- Code license: Apache License 2.0

HebPipe is installed as a Python package, but Hebrew Reader does not load HebPipe's full NLP pipeline.

HebPipe's own license notice states that some language-model resources may use licenses different from the Apache 2.0 code license.

## RFTokenizer

RFTokenizer performs the actual Hebrew word segmentation used by HebPipe.

- Project: https://github.com/amir-zeldes/RFTokenizer
- PyPI: https://pypi.org/project/rftokenizer/
- Author: Amir Zeldes
- Version used: 2.2.0
- Code license: Apache License 2.0

Hebrew Reader pins RFTokenizer 2.2.0 because HebPipe 4.0.2.0 uses the legacy Python 3 `.sm3` model format supported by that version.

## Hebrew segmentation resources

RFTokenizer's upstream documentation states that the data supplied for its Hebrew segmentation experiment is derived from the Universal Dependencies Hebrew Treebank and is made available under CC BY-NC-SA 4.0.

- RFTokenizer documentation:
  https://github.com/amir-zeldes/RFTokenizer
- UD Hebrew HTB:
  https://github.com/UniversalDependencies/UD_Hebrew-HTB
- CC BY-NC-SA 4.0:
  https://creativecommons.org/licenses/by-nc-sa/4.0/

The pretrained `heb.sm3` and `heb.seg` model files are downloaded locally during setup and are not committed to this repository.

HebPipe explicitly warns that language-model resources may have separate licensing terms. This notice therefore does not claim that every model artifact is licensed under Apache 2.0.

## Other dependencies

Licenses below are those declared by each package's metadata; the package's own license text applies. Nothing here is modified or bundled in this repository: packages are installed separately by `scripts/setup.py`, so the LGPL packages (psycopg, gensim) are used as ordinary installed libraries.

| Component | License | Use |
| --- | --- | --- |
| [Tesseract.js](https://github.com/naptha/tesseract.js) 5.1.1 and Tesseract `heb` language data | Apache-2.0 | Local OCR, loaded in the browser from a CDN |
| [Flair](https://github.com/flairNLP/flair) | MIT | Tagger used by the Hebrew segmentation model |
| [PyTorch](https://pytorch.org/) | BSD-3-Clause | Runs the Flair tagger |
| [Transformers](https://github.com/huggingface/transformers), [huggingface_hub](https://github.com/huggingface/huggingface_hub) | Apache-2.0 | Model loading |
| [scikit-learn](https://scikit-learn.org), [XGBoost](https://github.com/dmlc/xgboost), [joblib](https://joblib.readthedocs.io), [NumPy](https://numpy.org), [SciPy](https://scipy.org), [pandas](https://pandas.pydata.org) | BSD / Apache-2.0 | Segmentation model runtime |
| [gensim](https://radimrehurek.com/gensim/) | LGPL-2.1 | Flair dependency |
| [DepEdit](https://github.com/amir-zeldes/depedit) | Apache-2.0 | HebPipe dependency |
| [SQLAlchemy](https://www.sqlalchemy.org), [Alembic](https://alembic.sqlalchemy.org) | MIT | Database access and migrations |
| [psycopg](https://psycopg.org/) | LGPL-3.0 | PostgreSQL driver |
| [python-dotenv](https://github.com/theskumar/python-dotenv) | BSD-3-Clause | `.env` loading |
| [Google Cloud client libraries](https://github.com/googleapis/google-cloud-python) (Text-to-Speech, Vision, Translate) | Apache-2.0 | Optional cloud OCR, speech and translation |
| boto3, bpemb, conllu, Deprecated, ftfy, gdown, lxml, more-itertools, python-dateutil, regex, segtok, semver, tabulate, tqdm, urllib3, transformer-smaller-training-vocab | MIT, BSD, Apache-2.0 or MPL-2.0 | Flair dependencies |

Online services used at the user's request: Google Cloud APIs (optional), [MyMemory](https://mymemory.translated.net) (translation fallback) and a link to Reverso Context for examples. Their own terms apply.

## Scope

These notices document third-party software and resources used by Hebrew Reader. They do not replace, modify, or reinterpret the upstream licenses.
