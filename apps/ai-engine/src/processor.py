"""
RTSP Camera Processor (OpenCV + YOLO + ByteTrack).

This module runs independently from the NestJS administrative backend on an edge/GPU node.
Heavy CV dependencies (`cv2`, `ultralytics`, `supervision`) are imported lazily so the
service, geometry logic, ReID engine, and unit tests run cleanly in headless CI/dev.
"""

from dataclasses import dataclass
from typing import Any
from .geometry import Point, VirtualLine, detect_line_crossing, estimate_visual_category, point_in_polygon


@dataclass
class CameraPipelineConfig:
    church_id: str
    service_session_id: str
    entrance_id: str
    camera_id: str
    rtsp_url: str
    virtual_line: VirtualLine
    roi_polygon: list[Point]
    reference_adult_height_px: float = 360.0
    child_height_ratio: float = 0.68
    yolo_model_path: str = "yolov8n.pt"
    person_conf_threshold: float = 0.45


class CameraStreamProcessor:
    def __init__(self, config: CameraPipelineConfig) -> None:
        self.config = config
        self._last_centroids: dict[int, Point] = {}
        self._running = False

    def stop(self) -> None:
        self._running = False

    def process_track_update(
        self,
        tracker_id: int,
        bbox_xyxy: tuple[float, float, float, float],
        frame_width: int,
        frame_height: int,
    ) -> dict[str, Any] | None:
        """
        Pure-Python core step invoked per ByteTrack update.
        Checks ROI polygon, virtual line crossing direction, and anonymous height ratio.
        """
        x1, y1, x2, y2 = bbox_xyxy
        cx_norm = ((x1 + x2) / 2.0) / max(1, frame_width)
        # Foot/bottom-center anchor avoids perspective drift across doorway threshold
        cy_norm = y2 / max(1, frame_height)
        curr = (cx_norm, cy_norm)

        prev = self._last_centroids.get(tracker_id)
        self._last_centroids[tracker_id] = curr
        if prev is None:
            return None

        if self.config.roi_polygon and not point_in_polygon(curr, self.config.roi_polygon):
            return None

        direction = detect_line_crossing(prev, curr, self.config.virtual_line)
        if direction is None:
            return None

        category_hint, visual_conf = estimate_visual_category(
            bbox_height_px=max(0.0, y2 - y1),
            reference_adult_height_px=self.config.reference_adult_height_px,
            child_height_ratio=self.config.child_height_ratio,
        )
        return {
            "tracker_id": f"{self.config.camera_id}:{tracker_id}",
            "direction": direction,
            "visual_category_hint": category_hint,
            "visual_confidence": visual_conf,
        }

    def run_rtsp_loop(self, on_crossing_callback) -> None:
        """
        Opens RTSP stream via OpenCV and runs YOLOv8 + ByteTrack (requires opencv & ultralytics).
        """
        import cv2  # type: ignore
        from ultralytics import YOLO  # type: ignore

        model = YOLO(self.config.yolo_model_path)
        cap = cv2.VideoCapture(self.config.rtsp_url, cv2.CAP_FFMPEG)
        if not cap.isOpened():
            raise RuntimeError(f"Não foi possível conectar ao stream RTSP da câmera {self.config.camera_id}")

        self._running = True
        try:
            while self._running:
                ok, frame = cap.read()
                if not ok:
                    break
                h, w = frame.shape[:2]
                results = model.track(
                    frame,
                    classes=[0],  # COCO class 0 = person
                    conf=self.config.person_conf_threshold,
                    tracker="bytetrack.yaml",
                    persist=True,
                    verbose=False,
                )
                boxes = results[0].boxes if results else None
                if boxes is None or boxes.id is None:
                    continue
                ids = boxes.id.int().cpu().tolist()
                xyxys = boxes.xyxy.cpu().tolist()
                for tid, xyxy in zip(ids, xyxys):
                    event = self.process_track_update(tid, tuple(xyxy), w, h)
                    if event:
                        on_crossing_callback(event)
        finally:
            cap.release()
