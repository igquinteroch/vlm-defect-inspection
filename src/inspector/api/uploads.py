from fastapi import HTTPException, UploadFile

from inspector.images import Photo, UnreadableImage, read_photo

MAX_UPLOAD_BYTES = 10 * 1024 * 1024


def read_upload(upload: UploadFile) -> Photo:
    data = upload.file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "Image larger than 10 MB.")
    try:
        return read_photo(data)
    except UnreadableImage as exc:
        raise HTTPException(415, str(exc)) from exc
