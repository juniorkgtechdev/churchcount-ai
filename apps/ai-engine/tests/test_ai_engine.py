from src.geometry import VirtualLine, detect_line_crossing, estimate_visual_category, point_in_polygon
from src.reid import AnonymousSessionReid, InMemoryReidStore
from src.matcher import AuthorizedEmbedding, AuthorizedTeamMatcher
from src.client import sign_payload
from src.processor import CameraPipelineConfig, CameraStreamProcessor


def test_virtual_line_crossing_in_and_out():
    line = VirtualLine(id="l1", name="Main", p1=(0.1, 0.5), p2=(0.9, 0.5), in_vector=(0.0, 1.0))
    assert detect_line_crossing((0.5, 0.4), (0.5, 0.6), line) == "IN"
    assert detect_line_crossing((0.5, 0.6), (0.5, 0.4), line) == "OUT"
    assert detect_line_crossing((0.5, 0.2), (0.5, 0.3), line) is None
    # Crossing outside segment bounds ignored
    assert detect_line_crossing((0.02, 0.4), (0.02, 0.6), line) is None


def test_roi_polygon_filtering():
    roi = [(0.1, 0.1), (0.9, 0.1), (0.9, 0.9), (0.1, 0.9)]
    assert point_in_polygon((0.5, 0.5), roi) is True
    assert point_in_polygon((0.05, 0.5), roi) is False


def test_child_vs_adult_height_ratio():
    cat_child, conf_child = estimate_visual_category(180, 360, child_height_ratio=0.68)
    assert cat_child == "CHILD"
    assert conf_child > 0.6

    cat_adult, conf_adult = estimate_visual_category(350, 360, child_height_ratio=0.68)
    assert cat_adult == "ADULT"
    assert conf_adult > 0.7


def test_cross_camera_anonymous_reid_session_isolation():
    reid = AnonymousSessionReid(InMemoryReidStore(), threshold=0.80)
    vec_person_a = [0.9, 0.1, 0.2, 0.4, 0.8]
    vec_person_a_other_cam = [0.89, 0.11, 0.21, 0.39, 0.81]
    vec_person_b = [0.1, 0.9, 0.8, 0.1, 0.1]

    cid1, matched1, _ = reid.resolve_cluster("session-am", vec_person_a)
    cid2, matched2, sim2 = reid.resolve_cluster("session-am", vec_person_a_other_cam)
    cid3, matched3, _ = reid.resolve_cluster("session-am", vec_person_b)
    # Different session MUST NOT deduplicate against morning session
    cid4, matched4, _ = reid.resolve_cluster("session-pm", vec_person_a)

    assert matched1 is False
    assert matched2 is True and cid2 == cid1 and sim2 >= 0.80
    assert matched3 is False and cid3 != cid1
    assert matched4 is False and cid4 != cid1


def test_authorized_matcher_rejects_low_confidence():
    matcher = AuthorizedTeamMatcher(threshold=0.82)
    candidates = [AuthorizedEmbedding(person_type="STAFF", person_id="staff-joao", embedding=[1.0, 0.0, 0.0, 0.0])]
    hit = matcher.match([0.99, 0.05, 0.0, 0.0], candidates)
    assert hit is not None and hit.person_id == "staff-joao"
    miss = matcher.match([0.2, 0.95, 0.0, 0.0], candidates)
    assert miss is None


def test_processor_tracks_crossing_and_hmac_signing():
    line = VirtualLine(id="l1", name="Main", p1=(0.1, 0.5), p2=(0.9, 0.5), in_vector=(0.0, 1.0))
    cfg = CameraPipelineConfig(
        church_id="c1", service_session_id="s1", entrance_id="e1", camera_id="cam1",
        rtsp_url="rtsp://example", virtual_line=line, roi_polygon=[(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)],
    )
    proc = CameraStreamProcessor(cfg)
    assert proc.process_track_update(7, (450, 100, 550, 480), 1000, 1000) is None
    ev = proc.process_track_update(7, (450, 200, 550, 560), 1000, 1000)
    assert ev is not None
    assert ev["direction"] == "IN"
    assert ev["visual_category_hint"] == "ADULT"

    ts, sig = sign_payload('{"ok":true}', "secret", timestamp_ms=1700000000000)
    assert ts == "1700000000000"
    assert len(sig) == 64
