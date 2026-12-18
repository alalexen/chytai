"""Characters sent to Google Translation and Text-to-Speech, against their monthly free allowance."""

import logging
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert

from .database import session_scope
from .models import ApiUsage

logger = logging.getLogger(__name__)

# Free characters per month: Translation (Basic) and Text-to-Speech (WaveNet voices).
FREE_MONTHLY_CHARACTERS = {"translate": 500_000, "tts": 4_000_000}


def record_usage(service, characters):
    """Add characters to today's total for a service. A failure is logged, never raised:
    counting must not break translation or speech."""
    try:
        with session_scope() as session:
            session.execute(
                insert(ApiUsage).values(day=date.today(), service=service, characters=characters)
                .on_conflict_do_update(
                    index_elements=[ApiUsage.day, ApiUsage.service],
                    set_={"characters": ApiUsage.characters + characters},
                )
            )
    except Exception:
        logger.exception("Could not record %s usage", service)


def month_usage(session, today):
    """Characters used so far this month per service, with each free allowance."""
    totals = dict(session.execute(
        select(ApiUsage.service, func.sum(ApiUsage.characters))
        .where(ApiUsage.day >= today.replace(day=1))
        .group_by(ApiUsage.service)
    ).all())
    return {
        service: {"used": int(totals.get(service, 0)), "limit": limit}
        for service, limit in FREE_MONTHLY_CHARACTERS.items()
    }
