# Attur Home Care Chemicals — Django Edition

Full-stack Django recreation of **Attur Home Care Chemicals**, a bilingual (English & தமிழ்) home-based cleaning chemicals storefront with SQLite persistence, customer authentication, WhatsApp order routing, stock-aware delivery ETAs, voice search, an AI cleaning helper, private owner feedback inbox, and an Owner Control Panel.

## Quick Start

```bash
python manage.py migrate
python manage.py seed_store
python manage.py runserver
```

Then open: `http://127.0.0.1:8000/`

- **Default Owner Panel PIN:** `1234` (click **Owner** in the top bar)
- **Django Admin Panel:** `http://127.0.0.1:8000/admin/` (create a superuser via `python manage.py createsuperuser` if desired)

## Running Tests

```bash
python manage.py test
```
