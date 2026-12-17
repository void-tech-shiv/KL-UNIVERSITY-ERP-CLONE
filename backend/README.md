# Local Python demo

[FastAPI entry point](app/main.py) · [Calculator](app/calculator.py) · [Demo sessions](app/demo_sessions.py) · [Tests](tests/)

This service runs local demo sessions. Live sign-in is disabled here. For website and APK requests, use the [Next.js ERP routes](../frontend/app/api/erp/).

From `backend/`, in a Python 3.12 virtual environment, run

```sh
python -m pip install -r requirements.txt
python -m pytest -q
python -m uvicorn app.main:app --reload
```

Use demo inputs only. See [.env.example](.env.example) for settings.
