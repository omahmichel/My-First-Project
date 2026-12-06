"""Read-only, business-authorized barcode lookup for Mini Mart intake."""
import json
import re
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from django.core.cache import cache
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle
from rest_framework.views import APIView

from .general_barcode_catalogue import lookup_product
from .models import Product
from .views import BusinessProductAccessMixin


class BarcodeThrottle(UserRateThrottle):
    rate = "30/min"


def valid_barcode(value):
    return bool(re.fullmatch(r"[0-9]{8}|[0-9]{12,14}", value))


def catalogue_product(code):
    key = "stockflow:off:v1:" + code
    found = cache.get(key)
    if found is not None:
        return found
    url = ("https://world.openfoodfacts.org/api/v2/product/" + code +
           ".json?fields=code,product_name,product_name_en,brands,quantity,categories_tags")
    request = Request(url, headers={
        "User-Agent": "StockFlow/1.0 (https://stockflow-web-btlh.onrender.com)",
        "Accept": "application/json",
    })
    try:
        with urlopen(request, timeout=4) as response:
            raw = response.read(262145)
        if len(raw) > 262144:
            return {"status": "unavailable"}
        body = json.loads(raw)
    except HTTPError as exc:
        if exc.code == 404:
            body = {"status": 0}
        else:
            return {"status": "unavailable"}
    except (URLError, TimeoutError, OSError, ValueError):
        return {"status": "unavailable"}
    if not isinstance(body, dict):
        return {"status": "unavailable"}
    p = body.get("product")
    if body.get("status") != 1 or not isinstance(p, dict):
        result = {"status": "unknown"}
    else:
        def clean(value, limit):
            return value.strip()[:limit] if isinstance(value, str) else ""
        tags = p.get("categories_tags") or []
        categories = [t[3:].replace("-", " ") for t in tags
                      if isinstance(t, str) and t.startswith("en:")] if isinstance(tags, list) else []
        result = {"status": "matched", "source": "Open Food Facts", "sourceUrl":
                  "https://world.openfoodfacts.org/product/" + code,
                  "details": {"name": clean(p.get("product_name_en") or p.get("product_name"), 180),
                              "brand": clean(p.get("brands"), 120),
                              "category": clean(categories[-1] if categories else "", 120),
                              "packSize": clean(p.get("quantity"), 120)}}
    cache.set(key, result, 86400 if result["status"] == "matched" else 300)
    return result


class BusinessBarcodeLookupAPIView(BusinessProductAccessMixin, APIView):
    permission_classes = (IsAuthenticated,)
    throttle_classes = (BarcodeThrottle,)

    def get(self, request, business_id):
        business, denied = self.require_inventory_write_access()
        if denied is not None:
            return denied
        self.get_branch()  # Validate branch access using existing StockFlow rules.
        if business.business_type != "provision_mini_mart":
            return Response({"detail": "Barcode intake is available for Mini Mart businesses."}, status=400)
        code = str(request.query_params.get("barcode", "")).strip()
        if not valid_barcode(code):
            return Response({"detail": "Enter an 8, 12, 13 or 14 digit product barcode."}, status=400)
        # Never search another business or expose its prices/stock.
        matches = list(Product.objects.filter(business=business, retail_details__barcode=code)
                       .values("id", "name", "sku", "is_active")[:10])
        if matches:
            return Response({"status": "existing", "matches": matches})
        return Response(lookup_product(code, catalogue_product))
