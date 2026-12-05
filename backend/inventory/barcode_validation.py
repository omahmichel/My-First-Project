"""Called inside a transaction before saving a Mini Mart product."""
from rest_framework import serializers
from .models import Product


def check_barcode_for_save(business, details, instance=None):
    if business.business_type != "provision_mini_mart":
        return
    # A business-row lock serializes barcode checks across patched create/update calls.
    type(business).objects.select_for_update().get(pk=business.pk)
    if not isinstance(details, dict):
        raise serializers.ValidationError({"retailDetails": "Product details must be an object."})
    code = details.get("barcode", "")
    if not isinstance(code, str):
        raise serializers.ValidationError({"retailDetails": "Barcode must be text so leading zeros are preserved."})
    code = code.strip()
    if not code:
        return
    # Preserve legacy custom codes; the camera lookup itself accepts retail GTIN lengths.
    if len(code) > 100:
        raise serializers.ValidationError({"retailDetails": "Barcode is too long."})
    details["barcode"] = code
    duplicates = Product.objects.filter(business=business, retail_details__barcode=code)
    if instance is not None:
        duplicates = duplicates.exclude(pk=instance.pk)
    if duplicates.exists():
        raise serializers.ValidationError({"retailDetails": "This barcode is already assigned to a product in this business. Use its Adjust stock action instead."})
