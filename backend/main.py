
from fastapi import FastAPI
from sqlalchemy import text

from app.database.connection import Base, engine
from app.database.migrations import migrate_additive_columns
from app.models.company import Company
from app.models.conversation import ActionItem, Conversation, ConversationAttachment
from app.models.follow_up import FollowUp
from app.models.lead import Lead
from app.models.sales_dataset import UploadedSalesDataset
from app.models.user import RevokedToken, User
from app.routers.agent import router as agent_router
from app.routers.auth import router as auth_router
from app.routers.companies import router as companies_router
from app.routers.conversations import router as conversations_router
from app.routers.dashboard import router as dashboard_router
from app.routers.ai import router as ai_router
from app.routers.follow_ups import router as follow_ups_router
from app.routers.hubspot import router as hubspot_router
from app.routers.leads import router as leads_router
from app.routers.notifications import router as notifications_router
from app.routers.sales import router as sales_router
from fastapi.middleware.cors import CORSMiddleware

Base.metadata.create_all(bind=engine)
migrate_additive_columns(engine)
app = FastAPI(
    title="SalesGenie AI",
    description="AI Sales Assistant & Lead Intelligence Platform",
    version="1.0.0"
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(auth_router)
app.include_router(leads_router)
app.include_router(ai_router)
app.include_router(agent_router)
app.include_router(companies_router)
app.include_router(dashboard_router)
app.include_router(notifications_router)
app.include_router(hubspot_router)
app.include_router(conversations_router)
app.include_router(follow_ups_router)
app.include_router(sales_router)

@app.get("/")
def home():
    return {
        "message": "Welcome to SalesGenie AI!",
        "status": "Backend running"
    }

@app.get("/health")
def health_check():
    return {"status": "healthy"}

@app.get("/db-health")
def database_health():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
        return {"database": "connected"}
    except Exception as error:
        return {
            "database": "disconnected",
            "error": str(error)
        }
