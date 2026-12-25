"""Datos de la cuenta propia: perfil, avatar, contraseña y recuperación."""

from pydantic import BaseModel, Field


class ProfileUpdate(BaseModel):
    full_name: str | None = None
    job_title: str | None = None


class AvatarDibujado(BaseModel):
    """La variante de avatar que la persona eligió entre las que se le
    ofrecen. Es un número y no una imagen: el dibujo lo hace el navegador a
    partir del nombre, así que no hay nada que guardar ni que servir."""

    variante: int = Field(ge=0, le=5)


class PasswordChange(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8, max_length=128)


class RecoveryRequest(BaseModel):
    email: str = Field(min_length=3, max_length=180)


class BackupCodeUse(RecoveryRequest):
    code: str = Field(min_length=20, max_length=80)
    new_password: str = Field(min_length=8, max_length=128)


class CodeGeneration(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)


class PasswordLinkUse(BaseModel):
    token: str = Field(min_length=20, max_length=200)
    new_password: str = Field(min_length=8, max_length=128)
