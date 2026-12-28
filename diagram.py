import math
import zipfile
from datetime import date, datetime
from io import BytesIO

import pandas as pd
from flask import Flask, render_template, request
from openpyxl.utils.exceptions import InvalidFileException
from werkzeug.utils import secure_filename
from xlrd.biffh import XLRDError

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 32 * 1024 * 1024
ALLOWED_EXTENSIONS = {".csv", ".xlsx", ".xls"}


def json_value(value):
    if pd.isna(value):
        return None
    if isinstance(value, (pd.Timestamp, datetime, date)):
        return value.isoformat()
    if hasattr(value, "item"):
        value = value.item()
    if isinstance(value, float) and not math.isfinite(value):
        return None
    return value


def read_upload(upload):
    filename = secure_filename(upload.filename or "")
    extension = "." + filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if extension not in ALLOWED_EXTENSIONS:
        raise ValueError("Choose a CSV or Excel file (.csv, .xlsx, .xls).")

    content = upload.read()
    if not content:
        raise ValueError("The selected file is empty.")

    if extension == ".csv":
        frames = {"CSV data": pd.read_csv(BytesIO(content))}
    else:
        engine = "xlrd" if extension == ".xls" else "openpyxl"
        frames = pd.read_excel(BytesIO(content), sheet_name=None, engine=engine)

    sheets = {}
    for sheet_name, frame in frames.items():
        frame.columns = frame.columns.map(str)
        records = [
            {str(key): json_value(value) for key, value in row.items()}
            for row in frame.to_dict(orient="records")
        ]
        sheets[str(sheet_name)] = {"columns": list(frame.columns), "rows": records}

    if not sheets:
        raise ValueError("No worksheets with data were found in this file.")
    return filename, sheets


@app.route("/", methods=["GET", "POST"])
def index():
    filename = None
    sheets = {}
    error = None

    if request.method == "POST":
        upload = request.files.get("file")
        if upload is None or not upload.filename:
            error = "Choose a CSV or Excel file to get started."
        else:
            try:
                filename, sheets = read_upload(upload)
            except (
                ValueError,
                pd.errors.ParserError,
                pd.errors.EmptyDataError,
                InvalidFileException,
                XLRDError,
            ) as exc:
                error = str(exc)
            except (OSError, ImportError, zipfile.BadZipFile) as exc:
                error = f"Could not read the uploaded file: {exc}"

    return render_template(
        "index.html",
        filename=filename,
        sheets=sheets,
        error=error,
    )


@app.errorhandler(413)
def file_too_large(_error):
    return render_template(
        "index.html",
        filename=None,
        sheets={},
        error="The file is larger than the 32 MB upload limit.",
    ), 413


if __name__ == "__main__":
    app.run()
