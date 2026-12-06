"""Free general-product lookup; sends only the barcode, never shop records."""
import json
import re
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from django.core.cache import cache

PREFIX = 'stockflow:upcitemdb:free:v1:'


def clean(value, limit=120):
    return value.strip()[:limit] if isinstance(value, str) else ''


def same_code(value, code):
    return isinstance(value, str) and bool(re.fullmatch(r'[0-9]{8,14}', value)) and value.zfill(14) == code.zfill(14)


def cached_product(code):
    return cache.get(PREFIX + code)


def retry_seconds(headers):
    try:
        return max(10, min(86400, int(headers.get('Retry-After', ''))))
    except (ValueError, TypeError):
        try:
            return max(10, min(86400, int(headers.get('X-RateLimit-Reset', '')) - int(time.time())))
        except (ValueError, TypeError):
            return 60


def general_product(code):
    found = cached_product(code)
    if found is not None:
        return found
    if cache.get(PREFIX + 'blocked'):
        return {'status': 'limited'}
    # Best-effort shared-cache gate; provider limits remain authoritative across servers.
    if not cache.add(PREFIX + 'pace', True, 10):
        return {'status': 'limited', 'retryAfter': 10}
    request = Request('https://api.upcitemdb.com/prod/trial/lookup?upc=' + code,
                      headers={'Accept': 'application/json', 'User-Agent': 'StockFlow/1.0'})
    try:
        with urlopen(request, timeout=5) as response:
            raw = response.read(262145)
        if len(raw) > 262144:
            return {'status': 'unavailable'}
        body = json.loads(raw)
    except HTTPError as exc:
        if exc.code == 429:
            wait = retry_seconds(exc.headers)
            cache.set(PREFIX + 'blocked', True, wait)
            return {'status': 'limited', 'retryAfter': wait}
        if exc.code == 404:
            body = {'code': 'OK', 'items': []}
        elif exc.code == 400:
            return {'status': 'invalid'}
        else:
            return {'status': 'unavailable'}
    except (URLError, TimeoutError, OSError, ValueError):
        return {'status': 'unavailable'}
    if not isinstance(body, dict) or body.get('code') != 'OK' or not isinstance(body.get('items'), list):
        return {'status': 'unavailable'}
    if not body['items']:
        result = {'status': 'unknown'}
    else:
        # Do not accidentally substitute a single item for a different case/pack barcode.
        item = next((p for p in body['items'] if isinstance(p, dict) and any(
            same_code(p.get(k), code) for k in ('ean', 'upc', 'gtin'))), None)
        if item is None or not clean(item.get('title'), 180):
            return {'status': 'unavailable'}
        extras = [{'label': label, 'value': clean(item.get(field))} for field, label in (
            ('model', 'Model'), ('size', 'Size'), ('color', 'Colour'),
            ('weight', 'Weight'), ('dimension', 'Dimensions')) if clean(item.get(field))]
        result = {'status': 'matched', 'source': 'UPCitemdb',
                  'sourceUrl': 'https://www.upcitemdb.com/upc/' + code,
                  'details': {'name': clean(item.get('title'), 180), 'brand': clean(item.get('brand')),
                              'category': clean(clean(item.get('category'), 1000).split('>')[-1]),
                              'additionalSpecifications': extras}}
    cache.set(PREFIX + code, result, 86400 if result['status'] == 'matched' else 300)
    return result


def lookup_product(code, food_lookup):
    cached = cached_product(code)
    if cached and cached.get('status') == 'matched':
        return cached
    food = food_lookup(code)
    if food.get('status') == 'matched':
        return food
    general = general_product(code)
    if general.get('status') == 'matched':
        return general
    # Unknown is only shown when both sources actually completed with no match.
    if general.get('status') in ('limited', 'invalid'):
        return general
    if food.get('status') == 'unknown' and general.get('status') == 'unknown':
        return {'status': 'unknown'}
    return {'status': 'unavailable'}
