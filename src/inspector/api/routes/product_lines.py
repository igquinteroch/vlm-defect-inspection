import uuid
from typing import Annotated

from fastapi import APIRouter, File, HTTPException, Response, UploadFile
from sqlalchemy import select

from inspector.api.deps import AdminOnly, SessionDep, StorageDep, errors, file_response
from inspector.api.schemas import ProductLineOut, ProductLineUpdate
from inspector.api.uploads import read_upload
from inspector.db.models import DefectType, ProductLine, ReferenceImage
from inspector.images import content_type_of
from inspector.services.errors import Conflict, NotFound
from inspector.services.inspections import get_line
from inspector.vlm.pricing import PRICES

MAX_REFERENCES = 5

router = APIRouter(prefix="/product-lines", tags=["Product lines"])


@router.get("", summary="List product lines")
def list_product_lines(session: SessionDep) -> list[ProductLineOut]:
    """All lines with their configuration, inactive ones included."""
    lines = session.scalars(select(ProductLine).order_by(ProductLine.id))
    return [ProductLineOut.of(line) for line in lines]


@router.get("/{product_line_id}", summary="Get a product line", responses=errors(404))
def get_product_line(product_line_id: str, session: SessionDep) -> ProductLineOut:
    """One line with its mode, threshold, defect catalog and reference images."""
    return ProductLineOut.of(get_line(session, product_line_id))


@router.patch(
    "/{product_line_id}",
    summary="Change a product line",
    responses=errors(401, 404),
    dependencies=[AdminOnly],
)
def update_product_line(
    product_line_id: str, changes: ProductLineUpdate, session: SessionDep
) -> ProductLineOut:
    """Applies to the next inspections. Past ones keep the configuration they ran with.

    The published results were measured with the initial configuration. After a change in the mode,
    the threshold, the model, the texts or the references, they no longer describe this line.
    """
    line = get_line(session, product_line_id)
    values = changes.model_dump(exclude_unset=True, exclude={"defect_types"})
    if values.get("vlm_model", line.vlm_model) not in PRICES:
        raise HTTPException(422, f"Unknown model. Use one of: {', '.join(PRICES)}")
    for name, value in values.items():
        setattr(line, name, value)
    if changes.defect_types is not None:
        current = {t.id: t for t in line.defect_types}
        catalog = []
        for position, new in enumerate(changes.defect_types):
            item = current.get(new.id) or DefectType(id=new.id)
            item.description, item.position = new.description, position
            catalog.append(item)
        line.defect_types = catalog
    session.commit()
    return ProductLineOut.of(line)


@router.post(
    "/{product_line_id}/references",
    status_code=201,
    summary="Add a reference image",
    responses=errors(401, 404, 409, 413, 415),
    dependencies=[AdminOnly],
)
def add_reference(
    product_line_id: str,
    image: Annotated[UploadFile, File(description="JPEG or PNG photo of a good board.")],
    session: SessionDep,
    storage: StorageDep,
) -> ProductLineOut:
    """The VLM sees the references with every board in `vlm_fewshot`, so each one adds cost.

    The published results use two per line; the limit is five.
    """
    line = get_line(session, product_line_id)
    if len(line.references) >= MAX_REFERENCES:
        raise Conflict(f"A line can have {MAX_REFERENCES} reference images at most.")
    photo = read_upload(image)
    reference = ReferenceImage(id=uuid.uuid4())
    reference.image_key = f"references/{line.id}/{reference.id}{photo.extension}"
    reference.position = max((r.position for r in line.references), default=-1) + 1
    storage.put(reference.image_key, photo.data, photo.content_type)
    line.references.append(reference)
    session.commit()
    return ProductLineOut.of(line)


def _reference(session: SessionDep, product_line_id: str, reference_id: uuid.UUID):
    reference = session.get(ReferenceImage, reference_id)
    if reference is None or reference.product_line_id != product_line_id:
        raise NotFound("Reference image not found.")
    return reference


@router.get(
    "/{product_line_id}/references/{reference_id}",
    summary="Download a reference image",
    response_class=Response,
    responses=file_response("image/jpeg", "image/png") | errors(404),
)
def get_reference_image(
    product_line_id: str, reference_id: uuid.UUID, session: SessionDep, storage: StorageDep
) -> Response:
    """The photo as it was uploaded."""
    key = _reference(session, product_line_id, reference_id).image_key
    return Response(storage.get(key), media_type=content_type_of(key))


@router.delete(
    "/{product_line_id}/references/{reference_id}",
    status_code=204,
    summary="Delete a reference image",
    responses=errors(401, 404),
    dependencies=[AdminOnly],
)
def delete_reference(
    product_line_id: str, reference_id: uuid.UUID, session: SessionDep, storage: StorageDep
) -> None:
    """A line without references cannot inspect in `vlm_fewshot` until it gets a new one."""
    reference = _reference(session, product_line_id, reference_id)
    session.delete(reference)
    session.commit()
    storage.delete(reference.image_key)
