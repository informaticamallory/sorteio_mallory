from __future__ import annotations

import re
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import evento_atual, exigir_permissao, requer
from ..permissoes import Permissao
from ..models import AuditLog, Draw, Event, Participant, StatusSorteio, User
from ..schemas import SorteioOut
from ..services.exportacao import (
    nao_sorteados_csv,
    nao_sorteados_xlsx,
    resultados_csv,
    resultados_xlsx,
)
from ..services.sorteio import serializar_sorteio

router = APIRouter(prefix="/api/events/{event_id}/relatorio", tags=["relatorio"])

EXPORTAR = exigir_permissao(Permissao.EXPORTAR_RESULTADOS)


def _itens(db: Session, evento: Event, filtro: str) -> list[dict]:
    condicoes = [Draw.event_id == evento.id]
    if filtro == "entregues":
        condicoes += [Draw.status == StatusSorteio.VALIDO.value, Draw.entregue.is_(True)]
    elif filtro == "pendentes":
        condicoes += [Draw.status == StatusSorteio.VALIDO.value, Draw.entregue.is_(False)]
    elif filtro == "validos":
        condicoes.append(Draw.status == StatusSorteio.VALIDO.value)
    elif filtro == "anulados":
        condicoes.append(Draw.status == StatusSorteio.ANULADO.value)

    linhas = db.scalars(select(Draw).where(*condicoes).order_by(Draw.rodada)).all()
    return [serializar_sorteio(db, linha) for linha in linhas]


def _nome_arquivo(evento: Event, extensao: str) -> str:
    base = re.sub(r"[^a-zA-Z0-9]+", "-", evento.nome).strip("-").lower() or "evento"
    carimbo = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M")
    return f"sorteio-{base}-{carimbo}.{extensao}"


@router.get(
    "", response_model=list[SorteioOut], dependencies=requer(Permissao.CONSULTAR_RELATORIOS)
)
def listar(
    filtro: str = Query("todos", pattern="^(todos|validos|anulados|entregues|pendentes)$"),
    evento: Event = Depends(evento_atual),
    db: Session = Depends(get_db),
) -> list[SorteioOut]:
    return [SorteioOut(**item) for item in _itens(db, evento, filtro)]


@router.get("/export.csv")
def exportar_csv(
    filtro: str = Query("todos", pattern="^(todos|validos|anulados|entregues|pendentes)$"),
    evento: Event = Depends(evento_atual),
    db: Session = Depends(get_db),
    user: User = Depends(EXPORTAR),
) -> Response:
    conteudo = resultados_csv(_itens(db, evento, filtro), evento.fuso_horario)
    db.add(
        AuditLog(
            event_id=evento.id,
            usuario_id=user.id,
            acao="relatorio_exportado",
            detalhes={"formato": "csv", "filtro": filtro},
        )
    )
    db.commit()
    return Response(
        content=conteudo,
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="{_nome_arquivo(evento, "csv")}"'
        },
    )


@router.get("/export.xlsx")
def exportar_xlsx(
    filtro: str = Query("todos", pattern="^(todos|validos|anulados|entregues|pendentes)$"),
    evento: Event = Depends(evento_atual),
    db: Session = Depends(get_db),
    user: User = Depends(EXPORTAR),
) -> Response:
    conteudo = resultados_xlsx(_itens(db, evento, filtro), evento.fuso_horario, evento.nome)
    db.add(
        AuditLog(
            event_id=evento.id,
            usuario_id=user.id,
            acao="relatorio_exportado",
            detalhes={"formato": "xlsx", "filtro": filtro},
        )
    )
    db.commit()
    return Response(
        content=conteudo,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="{_nome_arquivo(evento, "xlsx")}"'
        },
    )


def _nao_sorteados(db: Session, evento: Event) -> list[dict]:
    """Presentes, participando do sorteio e sem premio VALIDO no evento.

    Quem teve o premio anulado (e nao ganhou outro) entra na lista, marcado.
    """
    com_premio = select(Draw.participant_id).where(
        Draw.event_id == evento.id, Draw.status == StatusSorteio.VALIDO.value
    )
    anulados = set(
        db.scalars(
            select(Draw.participant_id).where(
                Draw.event_id == evento.id, Draw.status == StatusSorteio.ANULADO.value
            )
        ).all()
    )
    pessoas = db.scalars(
        select(Participant)
        .where(
            Participant.event_id == evento.id,
            Participant.presente.is_(True),
            Participant.participando.is_(True),
            Participant.id.not_in(com_premio),
        )
        .order_by(Participant.nome_busca, Participant.id)
    ).all()
    return [
        {
            "id": p.id,
            "nome": p.nome,
            "matricula": p.matricula,
            "setor": p.setor,
            "pulseira": p.pulseira,
            "teve_premio_anulado": p.id in anulados,
        }
        for p in pessoas
    ]


@router.get("/nao-sorteados", dependencies=requer(Permissao.CONSULTAR_RELATORIOS))
def listar_nao_sorteados(
    evento: Event = Depends(evento_atual), db: Session = Depends(get_db)
) -> list[dict]:
    return _nao_sorteados(db, evento)


@router.get("/nao-sorteados/export.csv")
def exportar_nao_sorteados_csv(
    evento: Event = Depends(evento_atual),
    db: Session = Depends(get_db),
    user: User = Depends(EXPORTAR),
) -> Response:
    return _exportar_nao_sorteados(db, evento, user, "csv")


@router.get("/nao-sorteados/export.xlsx")
def exportar_nao_sorteados_xlsx(
    evento: Event = Depends(evento_atual),
    db: Session = Depends(get_db),
    user: User = Depends(EXPORTAR),
) -> Response:
    return _exportar_nao_sorteados(db, evento, user, "xlsx")


def _exportar_nao_sorteados(db: Session, evento: Event, user: User, formato: str) -> Response:
    itens = _nao_sorteados(db, evento)
    if formato == "csv":
        conteudo = nao_sorteados_csv(itens)
        tipo = "text/csv; charset=utf-8"
    else:
        conteudo = nao_sorteados_xlsx(itens, evento.fuso_horario, evento.nome)
        tipo = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    db.add(
        AuditLog(
            event_id=evento.id,
            usuario_id=user.id,
            acao="relatorio_exportado",
            detalhes={"formato": formato, "filtro": "nao_sorteados", "total": len(itens)},
        )
    )
    db.commit()
    nome = _nome_arquivo(evento, formato).replace("sorteio-", "nao-sorteados-", 1)
    return Response(
        content=conteudo,
        media_type=tipo,
        headers={"Content-Disposition": f'attachment; filename="{nome}"'},
    )


@router.get("/auditoria", dependencies=requer(Permissao.VISUALIZAR_AUDITORIA))
def auditoria(
    evento: Event = Depends(evento_atual), db: Session = Depends(get_db)
) -> list[dict]:
    linhas = db.scalars(
        select(AuditLog)
        .where(AuditLog.event_id == evento.id)
        .order_by(AuditLog.criado_em.desc())
        .limit(300)
    ).all()
    return [
        {
            "id": linha.id,
            "acao": linha.acao,
            "detalhes": linha.detalhes,
            "usuario": linha.usuario.nome if linha.usuario else "",
            "criado_em": linha.criado_em,
        }
        for linha in linhas
    ]
