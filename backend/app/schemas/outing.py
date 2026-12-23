from __future__ import annotations

from typing import Literal, Optional
from pydantic import BaseModel, EmailStr, Field


OutingStatus = Literal["active", "completed", "archived"]
ExpenseCategory = Literal[
    "Food",
    "Drinks",
    "Transport",
    "Accommodation",
    "Entertainment",
    "Shopping",
    "Miscellaneous",
]
SplitMethod = Literal[
    "equal",
    "unequal",
    "percentage",
    "quantity",
    "individual",
    "shared",
]
AdjustmentType = Literal["gst", "service_charge", "tip", "discount", "misc"]


class OutingCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    date: str = Field(..., min_length=8, max_length=32)
    location: Optional[str] = Field(default=None, max_length=160)
    currency: str = Field(default="INR", min_length=3, max_length=3)
    description: Optional[str] = Field(default=None, max_length=600)


class OutingUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    date: Optional[str] = Field(default=None, min_length=8, max_length=32)
    location: Optional[str] = Field(default=None, max_length=160)
    currency: Optional[str] = Field(default=None, min_length=3, max_length=3)
    description: Optional[str] = Field(default=None, max_length=600)
    status: Optional[OutingStatus] = None


class ParticipantCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    email: Optional[EmailStr] = None
    phone: Optional[str] = Field(default=None, max_length=30)
    avatar: Optional[str] = Field(default=None, max_length=300)
    notes: Optional[str] = Field(default=None, max_length=300)


class ParticipantUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=80)
    email: Optional[EmailStr] = None
    phone: Optional[str] = Field(default=None, max_length=30)
    avatar: Optional[str] = Field(default=None, max_length=300)
    notes: Optional[str] = Field(default=None, max_length=300)


class ExpenseAllocationInput(BaseModel):
    participant_id: str
    value: Optional[float] = None


class ExpensePayerInput(BaseModel):
    participant_id: str
    amount: float = Field(..., ge=0)


class ExpenseCreate(BaseModel):
    description: str = Field(..., min_length=1, max_length=160)
    category: ExpenseCategory = "Food"
    amount: float = Field(..., description="Total amount in major currency units (e.g. 92.50). Can be negative for discounts.")
    quantity: float = Field(default=1.0, gt=0)
    payer_participant_id: str
    payers: Optional[list[ExpensePayerInput]] = None
    split_method: SplitMethod = "equal"
    allocations: list[ExpenseAllocationInput] = Field(..., min_length=1)
    is_adjustment: bool = False
    adjustment_type: Optional[AdjustmentType] = None
    is_tax_inclusive: bool = False
    date: str = Field(..., min_length=8, max_length=32)
    notes: Optional[str] = Field(default=None, max_length=500)


class ExpenseUpdate(BaseModel):
    description: Optional[str] = Field(default=None, min_length=1, max_length=160)
    category: Optional[ExpenseCategory] = None
    amount: Optional[float] = None
    quantity: Optional[float] = Field(default=None, gt=0)
    payer_participant_id: Optional[str] = None
    payers: Optional[list[ExpensePayerInput]] = None
    split_method: Optional[SplitMethod] = None
    allocations: Optional[list[ExpenseAllocationInput]] = None
    is_adjustment: Optional[bool] = None
    adjustment_type: Optional[AdjustmentType] = None
    is_tax_inclusive: Optional[bool] = None
    date: Optional[str] = Field(default=None, min_length=8, max_length=32)
    notes: Optional[str] = Field(default=None, max_length=500)


class PaymentCreate(BaseModel):
    payer_participant_id: str
    receiver_participant_id: str
    amount: float = Field(..., gt=0)
    payment_date: str = Field(..., min_length=8, max_length=32)
    reference: Optional[str] = Field(default=None, max_length=120)
    status: Literal["completed", "partial"] = "completed"
