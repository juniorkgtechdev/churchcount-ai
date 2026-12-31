from dataclasses import dataclass
from typing import Literal, Sequence, Tuple

Point = Tuple[float, float]


@dataclass(frozen=True)
class VirtualLine:
    id: str
    name: str
    p1: Point  # normalized [0..1, 0..1]
    p2: Point
    in_vector: Point  # unit/direction vector pointing INTO the church


def _side(p: Point, a: Point, b: Point) -> float:
    """Signed area (cross product) determining which side of line a->b point p lies on."""
    return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])


def detect_line_crossing(
    prev_point: Point,
    curr_point: Point,
    line: VirtualLine,
    epsilon: float = 1e-6,
) -> Literal["IN", "OUT"] | None:
    """
    Returns "IN", "OUT", or None if the movement segment did not cross the virtual line.
    Uses sign change of the cross product + dot product against line.in_vector.
    """
    s_prev = _side(prev_point, line.p1, line.p2)
    s_curr = _side(curr_point, line.p1, line.p2)

    if abs(s_prev) < epsilon and abs(s_curr) < epsilon:
        return None
    if (s_prev > 0 and s_curr > 0) or (s_prev < 0 and s_curr < 0):
        return None

    # Check crossing within line segment bounds using parametric t
    dx_move = curr_point[0] - prev_point[0]
    dy_move = curr_point[1] - prev_point[1]
    dx_line = line.p2[0] - line.p1[0]
    dy_line = line.p2[1] - line.p1[1]
    denom = dx_move * dy_line - dy_move * dx_line
    if abs(denom) < epsilon:
        return None

    # Check crossing within line segment bounds using parametric u along line p1->p2
    # Solving: prev + t*move = p1 + u*line  =>  u = ((p1 - prev) x move) / (move x line)
    u = ((line.p1[0] - prev_point[0]) * dy_move - (line.p1[1] - prev_point[1]) * dx_move) / denom
    if u < 0.0 or u > 1.0:
        return None

    dot = dx_move * line.in_vector[0] + dy_move * line.in_vector[1]
    if abs(dot) < epsilon:
        return None
    return "IN" if dot > 0 else "OUT"


def point_in_polygon(point: Point, polygon: Sequence[Point]) -> bool:
    """Ray-casting check for ROI detection zone filtering."""
    if len(polygon) < 3:
        return True
    x, y = point
    inside = False
    n = len(polygon)
    j = n - 1
    for i in range(n):
        xi, yi = polygon[i]
        xj, yj = polygon[j]
        intersects = ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / ((yj - yi) or 1e-9) + xi)
        if intersects:
            inside = not inside
        j = i
    return inside


def estimate_visual_category(
    bbox_height_px: float,
    reference_adult_height_px: float,
    child_height_ratio: float = 0.68,
) -> tuple[Literal["ADULT", "CHILD"], float]:
    """
    Estimates anonymous ADULT vs CHILD category using calibrated doorway height ratio.
    Returns (category, confidence). Never stores images or biometric traits.
    """
    if reference_adult_height_px <= 0:
        return "ADULT", 0.5
    ratio = bbox_height_px / reference_adult_height_px
    margin = abs(ratio - child_height_ratio)
    confidence = min(0.96, max(0.52, 0.55 + margin * 1.4))
    if ratio < child_height_ratio:
        return "CHILD", round(confidence, 3)
    return "ADULT", round(confidence, 3)
