# IKAAP Chart — Sankey Dashboard

A Flask dashboard for uploading CSV or Excel data and exploring it as an interactive D3 Sankey diagram. The single-page interface has no sidebar and includes column selectors, circular-flow support, optional Plant and Material breakdowns, a data preview, and SVG export.

## Run locally

```bash
python -m venv .venv
source .venv/bin/activate  # Windows: .venv\Scripts\activate
pip install -r requirements.txt
flask --app diagram run
```

Open [http://127.0.0.1:5000](http://127.0.0.1:5000), upload a `.csv`, `.xlsx`, or `.xls` file, then choose the source, target, and numeric value columns. Excel worksheets can be switched from the dashboard.

The interface loads D3 and d3-sankey-circular from their public CDNs. Uploaded data is processed in memory for the request; it is not saved by the app.
