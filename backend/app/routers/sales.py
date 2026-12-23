from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from sqlalchemy.orm import Session

from app.core.security import get_current_user
from app.database.connection import get_db
from app.models.user import User
from app.schemas.sales import (
    SalesDashboardResponse,
    SalesPredictionRequest,
    SalesPredictionResponse,
    SalesUploadPreviewResponse,
)
from app.services.sales_analytics import (
    MAX_UPLOAD_BYTES,
    SalesDatasetError,
    build_sales_dashboard,
    delete_uploaded_sales_dataset,
    generate_sales_prediction,
    preview_uploaded_sales_file,
    save_uploaded_sales_file,
)

router = APIRouter(
    prefix="/api/sales",
    tags=["Sales Analytics & Prediction"],
    dependencies=[Depends(get_current_user)],
)


async def _read_upload_bytes(file: UploadFile) -> tuple[str, bytes]:
    content = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise SalesDatasetError("Files may not exceed 10 MB.")
    return (file.filename or "sales_dataset.csv"), content


@router.post("/upload/preview", response_model=SalesUploadPreviewResponse)
async def preview_sales_dataset_upload(
    file: UploadFile = File(...),
) -> SalesUploadPreviewResponse:
    try:
        filename, content = await _read_upload_bytes(file)
        return preview_uploaded_sales_file(filename, content)
    except SalesDatasetError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error


@router.post("/upload", response_model=SalesDashboardResponse)
async def upload_sales_dataset(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> SalesDashboardResponse:
    try:
        filename, content = await _read_upload_bytes(file)
        return save_uploaded_sales_file(
            db,
            filename,
            content,
            user_id=current_user.id,
        )
    except SalesDatasetError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error


@router.delete("/uploaded")
def remove_uploaded_sales_dataset(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, bool]:
    removed = delete_uploaded_sales_dataset(db, user_id=current_user.id)
    return {"removed": removed}


@router.get("/dashboard", response_model=SalesDashboardResponse)
def get_sales_dashboard(
    start_date: str | None = Query(default=None, max_length=20),
    end_date: str | None = Query(default=None, max_length=20),
    product_name: str | None = Query(default=None, max_length=120),
    product_category: str | None = Query(default=None, max_length=120),
    salesperson: str | None = Query(default=None, max_length=120),
    region: str | None = Query(default=None, max_length=120),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> SalesDashboardResponse:
    try:
        return build_sales_dashboard(
            db=db,
            user_id=current_user.id,
            start_date=start_date,
            end_date=end_date,
            product_name=product_name,
            product_category=product_category,
            salesperson=salesperson,
            region=region,
        )
    except SalesDatasetError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error


@router.post("/predict", response_model=SalesPredictionResponse)
def predict_sales(
    request: SalesPredictionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> SalesPredictionResponse:
    try:
        return generate_sales_prediction(request, db=db, user_id=current_user.id)
    except SalesDatasetError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error


@router.get("/forecast", response_model=SalesPredictionResponse)
def get_sales_forecast(
    horizon_months: int = Query(default=6, ge=1, le=12),
    product_name: str | None = Query(default=None, max_length=120),
    product_category: str | None = Query(default=None, max_length=120),
    region: str | None = Query(default=None, max_length=120),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> SalesPredictionResponse:
    try:
        return generate_sales_prediction(
            SalesPredictionRequest(
                horizon_months=horizon_months,
                product_name=product_name,
                product_category=product_category,
                region=region,
            ),
            db=db,
            user_id=current_user.id,
        )
    except SalesDatasetError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
