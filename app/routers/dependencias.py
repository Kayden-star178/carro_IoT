from typing import Annotated

from fastapi import Depends, Path, Request

from app.core.contenedor import Contenedor


def obtener_contenedor(request: Request) -> Contenedor:
    return request.app.state.contenedor


ContenedorDep = Annotated[Contenedor, Depends(obtener_contenedor)]
IdVehiculo = Annotated[int, Path(gt=0, description="Identificador del vehículo", examples=[1])]
IdComando = Annotated[int, Path(gt=0, description="Identificador del comando")]
IdDemo = Annotated[int, Path(gt=0, description="Identificador de la DEMO")]
IdMovimiento = Annotated[int, Path(gt=0, description="Identificador del movimiento de la DEMO")]


def sp(*nombres: str) -> str:
    """Línea de documentación con los Stored Procedures que intervienen."""
    return "\n\n**Stored Procedures:** " + " · ".join(f"`{n}`" for n in nombres)
