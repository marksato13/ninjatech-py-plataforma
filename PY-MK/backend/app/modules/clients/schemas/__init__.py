from app.modules.clients.schemas.client import (
    ClientAccessCandidate,
    ClientAccessCreate,
    ClientAccessRead,
    ClientCreate,
    ClientRead,
    ClientUpdate,
)
from app.modules.clients.schemas.contact import (
    ClientContactCreate,
    ClientContactRead,
    ClientContactUpdate,
)
from app.modules.clients.schemas.contract import (
    ClientServiceCreate,
    ClientServiceRead,
    ClientServiceUpdate,
)
from app.modules.clients.schemas.site import (
    ClientSiteCreate,
    ClientSiteRead,
    ClientSiteUpdate,
)

__all__ = [
    "ClientAccessCandidate",
    "ClientAccessCreate",
    "ClientAccessRead",
    "ClientContactCreate",
    "ClientContactRead",
    "ClientContactUpdate",
    "ClientCreate",
    "ClientRead",
    "ClientServiceCreate",
    "ClientServiceRead",
    "ClientServiceUpdate",
    "ClientSiteCreate",
    "ClientSiteRead",
    "ClientSiteUpdate",
    "ClientUpdate",
]
