from pathlib import Path
from unittest.mock import MagicMock, patch

from botocore.exceptions import ClientError

from backend.services.storage_provider import LocalStorageProvider, S3StorageProvider, existing_files


def _configured_provider(mock_boto: MagicMock) -> tuple[S3StorageProvider, MagicMock]:
    mock_client = MagicMock()
    mock_boto.return_value = mock_client
    settings = (
        patch("backend.services.storage_provider.S3_ENDPOINT_URL", "https://account.r2.example"),
        patch("backend.services.storage_provider.S3_ACCESS_KEY_ID", "test-key"),
        patch("backend.services.storage_provider.S3_SECRET_ACCESS_KEY", "test-secret"),
        patch("backend.services.storage_provider.S3_BUCKET_NAME", "test-bucket"),
    )
    for setting in settings:
        setting.start()
    try:
        return S3StorageProvider(), mock_client
    finally:
        for setting in reversed(settings):
            setting.stop()


def test_local_provider_uses_real_output_state(tmp_path: Path) -> None:
    provider = LocalStorageProvider(tmp_path)
    output = tmp_path / "test.mp4"

    assert provider.is_configured() is True
    assert provider.healthcheck() is True
    assert provider.file_exists("test.mp4") is False

    output.write_bytes(b"mp4")
    assert provider.upload_file(output, "test.mp4") is True
    assert provider.file_exists("test.mp4") is True
    assert provider.get_public_url("test.mp4") == "/api/video/download/test"
    assert provider.delete_file("test.mp4") is True
    assert provider.file_exists("test.mp4") is False


def test_local_provider_rejects_path_traversal(tmp_path: Path) -> None:
    provider = LocalStorageProvider(tmp_path)

    assert provider.file_exists("../secret.mp4") is False
    assert provider.delete_file("../secret.mp4") is False
    assert provider.get_public_url("../secret.mp4") is None


@patch("backend.services.storage_provider.boto3.client")
def test_s3_provider_missing_config_fails_closed(mock_boto: MagicMock) -> None:
    with (
        patch("backend.services.storage_provider.S3_ENDPOINT_URL", ""),
        patch("backend.services.storage_provider.S3_ACCESS_KEY_ID", ""),
        patch("backend.services.storage_provider.S3_SECRET_ACCESS_KEY", ""),
        patch("backend.services.storage_provider.S3_BUCKET_NAME", ""),
    ):
        provider = S3StorageProvider()

    assert provider.is_configured() is False
    assert provider.healthcheck() is False
    assert provider.upload_file(Path("test.mp4"), "test.mp4") is False
    assert provider.file_exists("test.mp4") is False
    assert provider.delete_file("test.mp4") is False
    assert provider.get_public_url("test.mp4") is None
    mock_boto.assert_not_called()


@patch("backend.services.storage_provider.boto3.client")
def test_s3_provider_upload_delete_exists_and_health(
    mock_boto: MagicMock,
    tmp_path: Path,
) -> None:
    provider, client = _configured_provider(mock_boto)
    output = tmp_path / "test.mp4"
    output.write_bytes(b"mp4")

    assert provider.is_configured() is True
    assert provider.healthcheck() is True
    assert provider.upload_file(output, "exports/test.mp4") is True
    client.upload_file.assert_called_once_with(
        str(output),
        "test-bucket",
        "exports/test.mp4",
        ExtraArgs={"ContentType": "video/mp4"},
    )
    assert provider.file_exists("exports/test.mp4") is True
    assert provider.delete_file("exports/test.mp4") is True
    client.head_bucket.assert_called_once_with(Bucket="test-bucket")
    client.head_object.assert_called_once_with(Bucket="test-bucket", Key="exports/test.mp4")
    client.delete_object.assert_called_once_with(Bucket="test-bucket", Key="exports/test.mp4")


@patch("backend.services.storage_provider.boto3.client")
def test_s3_provider_always_returns_expiring_presigned_url(mock_boto: MagicMock) -> None:
    provider, client = _configured_provider(mock_boto)
    client.generate_presigned_url.return_value = "https://signed.example.com/object"
    assert provider.get_public_url("exports/test.mp4") == "https://signed.example.com/object"
    client.generate_presigned_url.assert_called_once_with(
        "get_object",
        Params={"Bucket": "test-bucket", "Key": "exports/test.mp4"},
        ExpiresIn=3600,
    )


@patch("backend.services.storage_provider.boto3.client")
def test_s3_provider_can_sign_a_link_that_saves_the_file(mock_boto: MagicMock) -> None:
    provider, client = _configured_provider(mock_boto)
    provider.get_public_url("test.mp4", "Kayınpeder-dublaj.mp4")
    params = client.generate_presigned_url.call_args.kwargs["Params"]
    assert params["ResponseContentDisposition"] == (
        "attachment; filename*=UTF-8''Kay%C4%B1npeder-dublaj.mp4"
    )


@patch("backend.services.storage_provider.boto3.client")
def test_s3_provider_errors_do_not_expose_credentials(
    mock_boto: MagicMock,
    tmp_path: Path,
) -> None:
    provider, client = _configured_provider(mock_boto)
    output = tmp_path / "test.mp4"
    output.write_bytes(b"mp4")
    error = ClientError(
        {"Error": {"Code": "AccessDenied", "Message": "denied"}},
        "PutObject",
    )
    client.upload_file.side_effect = error

    assert provider.upload_file(output, "test.mp4") is False


@patch("backend.services.storage_provider.boto3.client")
def test_s3_provider_remembers_existing_files_until_deleted(mock_boto: MagicMock) -> None:
    provider, client = _configured_provider(mock_boto)
    assert existing_files(provider, ["a.mp4", "b.mp4", "a.mp4"]) == {"a.mp4", "b.mp4"}
    assert provider.file_exists("a.mp4") is True
    assert client.head_object.call_count == 2

    provider.delete_file("a.mp4")
    from botocore.exceptions import ClientError

    client.head_object.side_effect = ClientError({"Error": {"Code": "404"}}, "HeadObject")
    assert provider.file_exists("a.mp4") is False
    assert provider.file_exists("b.mp4") is True
    # A missing file is asked again every time; it may have just been uploaded.
    assert existing_files(provider, ["a.mp4"]) == set()
    client.head_object.side_effect = None
    assert existing_files(provider, ["a.mp4"]) == {"a.mp4"}


@patch("backend.services.storage_provider.boto3.client")
def test_s3_provider_does_not_call_a_file_missing_when_r2_has_a_bad_moment(mock_boto: MagicMock) -> None:
    from botocore.exceptions import ClientError

    provider, client = _configured_provider(mock_boto)
    client.head_object.side_effect = ClientError({"Error": {"Code": "503"}}, "HeadObject")
    assert provider.file_exists("x.mp4") is True
    client.head_object.side_effect = OSError("network down")
    assert provider.file_exists("x.mp4") is True
    client.head_object.side_effect = ClientError({"Error": {"Code": "NoSuchKey"}}, "HeadObject")
    assert provider.file_exists("x.mp4") is False
