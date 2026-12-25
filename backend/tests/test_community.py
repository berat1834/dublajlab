from datetime import date, datetime, timedelta, timezone
from unittest.mock import MagicMock
from uuid import uuid4

import pytest
from fastapi import Depends
from fastapi.testclient import TestClient

from backend import auth
from backend.database import get_db
from backend.main import app
from backend.models_db import (
    AdminAuditLog,
    CommentLike,
    DubbingComment,
    DubbingExport,
    DubbingLike,
    DubbingProject,
    User,
    WeeklyDub,
)
from backend.routers import public_router
from backend.routers.auth_router import get_current_user
from backend.services import weekly_dub_service
from backend.services.weekly_dub_service import Week, current_week

client = TestClient(app)


@pytest.fixture(autouse=True)
def community(db_session, monkeypatch):
    for model in (WeeklyDub, CommentLike, DubbingLike, DubbingComment, DubbingExport, DubbingProject):
        db_session.query(model).delete()
    db_session.commit()
    provider = MagicMock(provider_name="s3")
    provider.file_exists.return_value = True
    provider.get_public_url.side_effect = lambda name, *args: f"https://media.example.com/{name}"
    monkeypatch.setattr(public_router, "get_storage_provider", lambda: provider)
    monkeypatch.setattr("backend.services.storage_provider.get_storage_provider", lambda: provider)
    yield
    for dependency in (get_current_user, public_router.get_optional_user):
        app.dependency_overrides.pop(dependency, None)


def make_user(db, name="Üye", **values) -> str:
    user = User(email=f"{uuid4().hex}@example.com", display_name=name, **values)
    db.add(user)
    db.commit()
    return user.id


def make_dub(db, owner: str, title="Dub", *, keep_days=30, visibility="public", views=0) -> str:
    project = DubbingProject(
        user_id=owner, source_type="upload", title=title, status="completed",
        visibility=visibility, moderation_status="visible", view_count=views,
    )
    db.add(project)
    db.commit()
    db.add(DubbingExport(
        project_id=project.id, output_video_id=str(uuid4()), download_url="/x",
        retention_expires_at=datetime.now(timezone.utc) + timedelta(days=keep_days),
    ))
    db.commit()
    return project.id


def last_week() -> datetime:
    return current_week().starts_at - timedelta(days=2)


def like(db, project_id, *user_ids, at=None):
    db.add_all([DubbingLike(project_id=project_id, user_id=u, created_at=at or last_week()) for u in user_ids])
    db.commit()


def comment(db, project_id, user_id, body="Yorum", at=None, **values) -> str:
    row = DubbingComment(project_id=project_id, user_id=user_id, body=body, created_at=at or last_week(), **values)
    db.add(row)
    db.commit()
    return row.id


def sign_in(user_id: str):
    def current(db=Depends(get_db)):
        return db.get(User, user_id)

    app.dependency_overrides[get_current_user] = current
    app.dependency_overrides[public_router.get_optional_user] = current


def titles(query="") -> list[str]:
    return [item["title"] for item in client.get(f"/api/public/dubs{query}").json()]


# ── cards ─────────────────────────────────────────────────────────

def test_card_shows_comment_count_and_most_liked_comment(db_session):
    owner, first, second = (make_user(db_session, n) for n in ("Sahip", "Ayşe", "Can"))
    dub = make_dub(db_session, owner)
    liked = comment(db_session, dub, first, "Çok güldüm", at=last_week())
    comment(db_session, dub, second, "Daha yeni", at=last_week() + timedelta(hours=1))
    comment(db_session, dub, second, "Gizli", at=last_week() + timedelta(hours=2), status="hidden")

    card = client.get("/api/public/dubs").json()[0]
    assert card["comment_count"] == 2
    assert card["top_comment"]["body"] == "Daha yeni"

    sign_in(second)
    assert client.post(f"/api/public/dubs/{dub}/comments/{liked}/like").status_code == 200
    assert client.post(f"/api/public/dubs/{dub}/comments/{liked}/like").status_code == 200
    card = client.get("/api/public/dubs").json()[0]
    assert card["top_comment"] == {
        "id": liked, "user_id": first, "display_name": "Ayşe", "body": "Çok güldüm", "like_count": 1,
    }
    listed = {c["id"]: c for c in client.get(f"/api/public/dubs/{dub}/comments").json()}
    assert (listed[liked]["like_count"], listed[liked]["liked_by_me"]) == (1, True)

    assert client.delete(f"/api/public/dubs/{dub}/comments/{liked}/like").status_code == 200
    assert client.get("/api/public/dubs").json()[0]["top_comment"]["like_count"] == 0


def test_card_without_comments(db_session):
    make_dub(db_session, make_user(db_session))
    card = client.get("/api/public/dubs").json()[0]
    assert (card["comment_count"], card["top_comment"]) == (0, None)


def test_hidden_or_foreign_comment_cannot_be_liked(db_session):
    user = make_user(db_session)
    dub, other = make_dub(db_session, user), make_dub(db_session, user)
    hidden = comment(db_session, dub, user, status="hidden")
    visible = comment(db_session, dub, user)
    sign_in(user)
    assert client.post(f"/api/public/dubs/{dub}/comments/{hidden}/like").status_code == 404
    assert client.post(f"/api/public/dubs/{other}/comments/{visible}/like").status_code == 404
    assert db_session.query(CommentLike).count() == 0


def test_comment_like_needs_login(db_session):
    user = make_user(db_session)
    dub = make_dub(db_session, user)
    assert client.post(f"/api/public/dubs/{dub}/comments/{comment(db_session, dub, user)}/like").status_code == 401


def test_sorting_by_likes_and_expired_dubs_do_not_take_up_places(db_session):
    owner, fan = make_user(db_session), make_user(db_session)
    loved = make_dub(db_session, owner, "Sevilen")
    make_dub(db_session, owner, "Süresi dolmuş", keep_days=-1)
    db_session.get(DubbingProject, loved).created_at = datetime.now(timezone.utc) - timedelta(days=3)
    db_session.commit()
    make_dub(db_session, owner, "Yeni")
    like(db_session, loved, fan)

    assert titles() == ["Yeni", "Sevilen"]
    assert titles("?sort=top") == ["Sevilen", "Yeni"]
    assert titles("?limit=1&offset=1") == ["Sevilen"]
    assert client.get("/api/public/dubs?sort=random").status_code == 422


# ── retention ─────────────────────────────────────────────────────

def test_publishing_keeps_the_dub_thirty_days_from_its_creation(db_session):
    owner = make_user(db_session)
    dub = make_dub(db_session, owner, keep_days=1, visibility="private")
    export = db_session.query(DubbingExport).filter_by(project_id=dub).one()
    created = datetime.now(timezone.utc) - timedelta(hours=12)
    export.created_at = created
    db_session.commit()
    sign_in(owner)

    for visibility in ("public", "private", "public"):
        assert client.patch(f"/api/me/projects/{dub}", json={"visibility": visibility}).status_code == 200
    db_session.expire_all()
    expires = db_session.query(DubbingExport).filter_by(project_id=dub).one().retention_expires_at
    assert abs(expires.replace(tzinfo=timezone.utc) - (created + timedelta(days=30))) < timedelta(seconds=2)


def test_making_a_free_dub_private_gives_back_the_free_retention(db_session):
    owner = make_user(db_session)
    dub = make_dub(db_session, owner, keep_days=1, visibility="private")
    export = db_session.query(DubbingExport).filter_by(project_id=dub).one()
    export.created_at = datetime.now(timezone.utc) - timedelta(days=3)
    db_session.commit()
    sign_in(owner)

    assert client.patch(f"/api/me/projects/{dub}", json={"visibility": "public"}).status_code == 200
    assert client.patch(f"/api/me/projects/{dub}", json={"visibility": "private"}).status_code == 200
    db_session.expire_all()
    expires = db_session.query(DubbingExport).filter_by(project_id=dub).one().retention_expires_at
    # Not 30 days any more, but still 24 hours to download it.
    expected = datetime.now(timezone.utc) + timedelta(hours=24)
    assert abs(expires.replace(tzinfo=timezone.utc) - expected) < timedelta(seconds=5)

    # Renaming a private dub does not touch its retention.
    assert client.patch(f"/api/me/projects/{dub}", json={"title": "Yeni ad"}).status_code == 200
    db_session.expire_all()
    assert db_session.query(DubbingExport).filter_by(project_id=dub).one().retention_expires_at == expires


# ── dub of the week ───────────────────────────────────────────────

def weekly() -> dict:
    response = client.get("/api/public/weekly-dub")
    assert response.status_code == 200
    return response.json()


def test_week_starts_on_monday_in_turkish_time():
    sunday_evening_utc = datetime(2026, 12, 13, 20, 59, tzinfo=timezone.utc)
    assert current_week(sunday_evening_utc) == Week(date(2026, 12, 7))
    assert current_week(sunday_evening_utc + timedelta(minutes=1)) == Week(date(2026, 12, 14))


def test_no_winner_without_two_other_people(db_session):
    owner, fan = make_user(db_session), make_user(db_session)
    dub = make_dub(db_session, owner, views=1000)
    like(db_session, dub, owner, fan)
    comment(db_session, dub, owner)
    comment(db_session, dub, fan)
    result = weekly()
    assert (result["dub"], result["source"]) == (None, None)
    assert db_session.query(WeeklyDub).count() == 0


def test_winner_is_chosen_from_last_week_and_stays(db_session):
    owner, *fans = (make_user(db_session) for _ in range(5))
    best, other, now_popular = (make_dub(db_session, owner, t) for t in ("Kazanan", "İkinci", "Bu hafta"))
    like(db_session, best, *fans[:3])
    like(db_session, other, *fans[:2])
    like(db_session, now_popular, *fans, at=datetime.now(timezone.utc))

    result = weekly()
    assert (result["dub"]["title"], result["source"]) == ("Kazanan", "auto")
    db_session.query(DubbingLike).filter_by(project_id=best).delete()
    db_session.commit()
    assert weekly()["dub"]["title"] == "Kazanan"


def test_many_comments_from_one_person_count_once(db_session):
    owner, *fans = (make_user(db_session) for _ in range(3))
    spammed, liked = make_dub(db_session, owner, "Çok yorum"), make_dub(db_session, owner, "Beğeni")
    for _ in range(20):
        comment(db_session, spammed, fans[0])
    comment(db_session, spammed, fans[1])
    like(db_session, liked, *fans)
    assert weekly()["dub"]["title"] == "Beğeni"


def test_hidden_winner_is_replaced(db_session):
    owner, *fans = (make_user(db_session) for _ in range(4))
    best, second = make_dub(db_session, owner, "Kazanan"), make_dub(db_session, owner, "İkinci")
    like(db_session, best, *fans)
    like(db_session, second, *fans[:2])
    assert weekly()["dub"]["title"] == "Kazanan"
    db_session.get(DubbingProject, best).moderation_status = "hidden"
    db_session.commit()
    assert weekly()["dub"]["title"] == "İkinci"


def test_winner_whose_file_is_gone_is_replaced(db_session, monkeypatch):
    owner, *fans = (make_user(db_session) for _ in range(4))
    best, second = make_dub(db_session, owner, "Kazanan"), make_dub(db_session, owner, "İkinci")
    like(db_session, best, *fans)
    like(db_session, second, *fans[:2])
    assert weekly()["dub"]["title"] == "Kazanan"

    gone = db_session.query(DubbingExport).filter_by(project_id=best).one().output_video_id
    provider = public_router.get_storage_provider()
    provider.file_exists.side_effect = lambda name: gone not in name
    result = weekly()
    assert (result["dub"]["title"], result["source"]) == ("İkinci", "auto")
    assert weekly()["dub"]["title"] == "İkinci"


def test_two_broken_dubs_do_not_replace_each_other(db_session):
    owner, *fans = (make_user(db_session) for _ in range(5))
    first, second, third = (make_dub(db_session, owner, t) for t in ("Bir", "İki", "Üç"))
    like(db_session, first, *fans)
    like(db_session, second, *fans[:3])
    like(db_session, third, *fans[:2])
    assert weekly()["dub"]["title"] == "Bir"

    gone = {db_session.query(DubbingExport).filter_by(project_id=p).one().output_video_id for p in (first, second)}
    public_router.get_storage_provider().file_exists.side_effect = lambda name: not any(g in name for g in gone)
    assert weekly()["dub"]["title"] == "Üç"
    assert weekly()["dub"]["title"] == "Üç"


def test_admin_choice_is_not_replaced_by_a_storage_problem(db_session):
    owner, *fans = (make_user(db_session) for _ in range(3))
    popular, chosen = make_dub(db_session, owner, "Otomatik"), make_dub(db_session, owner, "Seçilen")
    like(db_session, popular, *fans)
    weekly_dub_service.store_selection(db_session, current_week(), chosen, source="admin")
    public_router.get_storage_provider().file_exists.return_value = False
    assert weekly()["dub"] is None
    assert db_session.get(WeeklyDub, current_week().start).project_id == chosen


def test_dub_that_expires_during_the_week_is_not_chosen(db_session):
    owner, *fans = (make_user(db_session) for _ in range(3))
    dub = make_dub(db_session, owner, keep_days=0.001)
    like(db_session, dub, *fans)
    assert weekly()["dub"] is None


def test_admin_chooses_and_returns_to_automatic(db_session):
    owner, *fans = (make_user(db_session) for _ in range(3))
    popular, chosen = make_dub(db_session, owner, "Otomatik"), make_dub(db_session, owner, "Seçilen")
    private = make_dub(db_session, owner, visibility="private")
    like(db_session, popular, *fans)
    admin = make_user(db_session, role="admin", mfa_enabled=True)
    sign_in(admin)
    headers = {"Authorization": f"Bearer {auth.create_access_token({'sub': admin, 'amr': 'totp'})}"}

    def choose(project_id):
        return client.post("/api/admin/weekly-dub", json={"project_id": project_id}, headers=headers).status_code

    assert choose(private) == 409
    assert choose(chosen) == 204
    assert (weekly()["dub"]["title"], weekly()["source"]) == ("Seçilen", "admin")
    assert client.delete("/api/admin/weekly-dub", headers=headers).status_code == 204
    assert (weekly()["dub"]["title"], weekly()["source"]) == ("Otomatik", "auto")
    actions = {row.action for row in db_session.query(AdminAuditLog).filter_by(admin_user_id=admin)}
    assert actions == {"weekly_dub_selected", "weekly_dub_reset"}


def test_normal_user_cannot_choose(db_session):
    user = make_user(db_session)
    sign_in(user)
    response = client.post("/api/admin/weekly-dub", json={"project_id": make_dub(db_session, user)})
    assert response.status_code == 403


def test_deleting_dub_or_account_leaves_nothing_behind(db_session):
    owner, fan = make_user(db_session), make_user(db_session, "Fan Kişi")
    dub, other = make_dub(db_session, owner), make_dub(db_session, owner, "Diğer")
    liked = comment(db_session, dub, fan)
    fan_comment = comment(db_session, other, fan)
    db_session.add_all([
        CommentLike(comment_id=liked, user_id=owner), CommentLike(comment_id=fan_comment, user_id=owner),
        CommentLike(comment_id=comment(db_session, other, owner), user_id=fan),
    ])
    db_session.commit()
    weekly_dub_service.store_selection(db_session, current_week(), dub, source="admin")

    sign_in(owner)
    assert client.delete(f"/api/me/projects/{dub}").status_code == 204
    assert db_session.query(WeeklyDub).count() == 0
    assert db_session.query(CommentLike).count() == 2

    sign_in(fan)
    assert client.request("DELETE", "/api/me/account", json={"confirmation": "Fan Kişi"}).status_code == 204
    assert db_session.query(CommentLike).count() == 0


def test_owner_renames_a_dub_but_not_to_blank(db_session):
    owner = make_user(db_session)
    dub = make_dub(db_session, owner, "adalar_vapuru.mp4")
    sign_in(owner)

    def rename(title):
        return client.patch(f"/api/me/projects/{dub}", json={"title": title})

    assert rename("  Martılar  ").json()["title"] == "Martılar"
    assert rename("   ").status_code == 422
    assert rename("x" * 101).status_code == 422
    assert titles() == ["Martılar"]


@pytest.mark.parametrize("filename, title", [
    ("adalar_vapuru_martilar.mp4", "adalar vapuru martilar"),
    ("Bölüm 1.2.MOV", "Bölüm 1.2"),
    ("_.mp4", "Yedek ad"),
    (None, "Yedek ad"),
])
def test_default_title_is_readable(filename, title):
    from backend.routers.jobs import title_from_filename

    assert title_from_filename({"original_filename": filename}, "Yedek ad") == title
