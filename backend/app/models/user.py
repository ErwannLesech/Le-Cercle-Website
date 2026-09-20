from typing import Any
from uuid import UUID

from pydantic import BaseModel


class UserOut(BaseModel):
    id: UUID
    display_name: str
    is_admin: bool
    locale: str
    theme: str

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> "UserOut":
        return cls(
            id=row["id"],
            display_name=row["display_name"],
            is_admin=row["is_admin"],
            locale=row["locale"],
            theme=row["theme"],
        )


class MeOut(BaseModel):
    # None = visiteur non connecté (réponse 200, pas d'erreur dans la console du navigateur).
    user: UserOut | None
