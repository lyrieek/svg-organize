use std::fmt::Write;

#[derive(Debug, Clone, Copy)]
struct Point {
    x: f64,
    y: f64,
}

#[derive(Debug, Clone)]
enum PathSegment {
    Line {
        start: Point,
        end: Point,
    },
    Cubic {
        start: Point,
        c1: Point,
        c2: Point,
        end: Point,
    },
    Quad {
        start: Point,
        c: Point,
        end: Point,
    },
    Arc {
        start: Point,
        rx: f64,
        ry: f64,
        x_axis_rotation: f64,
        large_arc_flag: u8,
        sweep_flag: u8,
        end: Point,
    },
}

impl PathSegment {
    fn start(&self) -> Point {
        match *self {
            Self::Line { start, .. }
            | Self::Cubic { start, .. }
            | Self::Quad { start, .. }
            | Self::Arc { start, .. } => start,
        }
    }

    fn end(&self) -> Point {
        match *self {
            Self::Line { end, .. }
            | Self::Cubic { end, .. }
            | Self::Quad { end, .. }
            | Self::Arc { end, .. } => end,
        }
    }
}

#[derive(Debug, Clone)]
struct Subpath {
    start: Point,
    segments: Vec<PathSegment>,
    closed: bool,
}

fn push_fmt(out: &mut String, n: f64) {
    let rounded = (n * 1000.0).round() / 1000.0;
    if rounded == 0.0 {
        out.push('0');
    } else {
        let _ = write!(out, "{rounded}");
    }
}

/// Tokenize an SVG path `d` string into command letters and numbers,
/// properly handling arc flags (`0`/`1` without separators) and signs/exponents.
fn tokenize_path_data(d: &str) -> Vec<&str> {
    let bytes = d.as_bytes();
    let len = bytes.len();
    let mut tokens = Vec::new();
    let mut i = 0;

    let mut current_cmd: u8 = 0;
    let mut arg_index: usize = 0;

    while i < len {
        let ch = bytes[i];
        if matches!(ch, b' ' | b'\t' | b'\n' | b'\r' | b',') {
            i += 1;
            continue;
        }

        if ch.is_ascii_alphabetic() && ch != b'e' && ch != b'E' {
            tokens.push(&d[i..i + 1]);
            current_cmd = ch;
            arg_index = 0;
            i += 1;
            continue;
        }

        // Arc commands (A/a) have 7 args; args 3 (large-arc) and 4 (sweep) are single-bit flags
        if current_cmd.eq_ignore_ascii_case(&b'A') && (arg_index % 7 == 3 || arg_index % 7 == 4) {
            if ch == b'0' || ch == b'1' {
                tokens.push(&d[i..i + 1]);
                arg_index += 1;
                i += 1;
                continue;
            }
        }

        // Parse a number: [+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?
        let start = i;
        if bytes[i] == b'+' || bytes[i] == b'-' {
            i += 1;
        }
        while i < len && bytes[i].is_ascii_digit() {
            i += 1;
        }
        if i < len && bytes[i] == b'.' {
            i += 1;
            while i < len && bytes[i].is_ascii_digit() {
                i += 1;
            }
        }
        if i < len && (bytes[i] == b'e' || bytes[i] == b'E') {
            let exp_pos = i;
            i += 1;
            if i < len && (bytes[i] == b'+' || bytes[i] == b'-') {
                i += 1;
            }
            if i < len && bytes[i].is_ascii_digit() {
                while i < len && bytes[i].is_ascii_digit() {
                    i += 1;
                }
            } else {
                i = exp_pos;
            }
        }

        if i > start {
            tokens.push(&d[start..i]);
            arg_index += 1;
        } else {
            i += 1;
        }
    }

    tokens
}

fn is_cmd_token(tok: &str) -> bool {
    tok.len() == 1 && tok.as_bytes()[0].is_ascii_alphabetic()
}

/// Parse SVG path `d` into normalized absolute subpaths.
fn parse_subpaths(d: &str) -> Vec<Subpath> {
    let tokens = tokenize_path_data(d);
    let mut subpaths: Vec<Subpath> = Vec::new();

    let mut idx: usize = 0;
    let mut cur = Point { x: 0.0, y: 0.0 };
    let mut start = Point { x: 0.0, y: 0.0 };
    let mut current_subpath_idx: Option<usize> = None;
    let mut last_cmd: u8 = 0;
    let mut last_cubic_ctrl: Option<Point> = None;
    let mut last_quad_ctrl: Option<Point> = None;

    let next_num = |tokens: &[&str], idx: &mut usize| -> f64 {
        let raw = tokens.get(*idx).copied().unwrap_or("");
        *idx += 1;
        match raw.parse::<f64>() {
            Ok(v) if v.is_finite() => v,
            _ => 0.0,
        }
    };

    let ensure_subpath =
        |subpaths: &mut Vec<Subpath>, current_idx: &mut Option<usize>, cur: Point| -> usize {
            if let Some(i) = *current_idx {
                i
            } else {
                subpaths.push(Subpath {
                    start: cur,
                    segments: Vec::new(),
                    closed: false,
                });
                let i = subpaths.len() - 1;
                *current_idx = Some(i);
                i
            }
        };

    while idx < tokens.len() {
        let token = tokens[idx];
        if !is_cmd_token(token) {
            idx += 1;
            continue;
        }
        let cmd = token.as_bytes()[0];
        idx += 1;

        let is_rel = cmd.is_ascii_lowercase();
        let upper = cmd.to_ascii_uppercase();

        if upper == b'Z' {
            if let Some(sp_idx) = current_subpath_idx {
                subpaths[sp_idx].closed = true;
                cur = start;
            }
            last_cubic_ctrl = None;
            last_quad_ctrl = None;
            last_cmd = upper;
            continue;
        }

        let mut first_pair = true;
        while idx < tokens.len() && !is_cmd_token(tokens[idx]) {
            match upper {
                b'M' => {
                    let x = next_num(&tokens, &mut idx) + if is_rel { cur.x } else { 0.0 };
                    let y = next_num(&tokens, &mut idx) + if is_rel { cur.y } else { 0.0 };
                    if first_pair {
                        cur = Point { x, y };
                        start = cur;
                        subpaths.push(Subpath {
                            start: cur,
                            segments: Vec::new(),
                            closed: false,
                        });
                        current_subpath_idx = Some(subpaths.len() - 1);
                        first_pair = false;
                    } else {
                        let sp_idx = ensure_subpath(&mut subpaths, &mut current_subpath_idx, cur);
                        let end = Point { x, y };
                        subpaths[sp_idx]
                            .segments
                            .push(PathSegment::Line { start: cur, end });
                        cur = end;
                    }
                    last_cubic_ctrl = None;
                    last_quad_ctrl = None;
                }
                b'L' => {
                    let sp_idx = ensure_subpath(&mut subpaths, &mut current_subpath_idx, cur);
                    let end = Point {
                        x: next_num(&tokens, &mut idx) + if is_rel { cur.x } else { 0.0 },
                        y: next_num(&tokens, &mut idx) + if is_rel { cur.y } else { 0.0 },
                    };
                    subpaths[sp_idx]
                        .segments
                        .push(PathSegment::Line { start: cur, end });
                    cur = end;
                    last_cubic_ctrl = None;
                    last_quad_ctrl = None;
                }
                b'H' => {
                    let sp_idx = ensure_subpath(&mut subpaths, &mut current_subpath_idx, cur);
                    let end = Point {
                        x: next_num(&tokens, &mut idx) + if is_rel { cur.x } else { 0.0 },
                        y: cur.y,
                    };
                    subpaths[sp_idx]
                        .segments
                        .push(PathSegment::Line { start: cur, end });
                    cur = end;
                    last_cubic_ctrl = None;
                    last_quad_ctrl = None;
                }
                b'V' => {
                    let sp_idx = ensure_subpath(&mut subpaths, &mut current_subpath_idx, cur);
                    let end = Point {
                        x: cur.x,
                        y: next_num(&tokens, &mut idx) + if is_rel { cur.y } else { 0.0 },
                    };
                    subpaths[sp_idx]
                        .segments
                        .push(PathSegment::Line { start: cur, end });
                    cur = end;
                    last_cubic_ctrl = None;
                    last_quad_ctrl = None;
                }
                b'C' => {
                    let sp_idx = ensure_subpath(&mut subpaths, &mut current_subpath_idx, cur);
                    let c1 = Point {
                        x: next_num(&tokens, &mut idx) + if is_rel { cur.x } else { 0.0 },
                        y: next_num(&tokens, &mut idx) + if is_rel { cur.y } else { 0.0 },
                    };
                    let c2 = Point {
                        x: next_num(&tokens, &mut idx) + if is_rel { cur.x } else { 0.0 },
                        y: next_num(&tokens, &mut idx) + if is_rel { cur.y } else { 0.0 },
                    };
                    let end = Point {
                        x: next_num(&tokens, &mut idx) + if is_rel { cur.x } else { 0.0 },
                        y: next_num(&tokens, &mut idx) + if is_rel { cur.y } else { 0.0 },
                    };
                    subpaths[sp_idx].segments.push(PathSegment::Cubic {
                        start: cur,
                        c1,
                        c2,
                        end,
                    });
                    last_cubic_ctrl = Some(c2);
                    last_quad_ctrl = None;
                    cur = end;
                }
                b'S' => {
                    let sp_idx = ensure_subpath(&mut subpaths, &mut current_subpath_idx, cur);
                    let c1 = if last_cmd == b'C' || last_cmd == b'S' {
                        let prev = last_cubic_ctrl.unwrap_or(cur);
                        Point {
                            x: 2.0 * cur.x - prev.x,
                            y: 2.0 * cur.y - prev.y,
                        }
                    } else {
                        cur
                    };
                    let c2 = Point {
                        x: next_num(&tokens, &mut idx) + if is_rel { cur.x } else { 0.0 },
                        y: next_num(&tokens, &mut idx) + if is_rel { cur.y } else { 0.0 },
                    };
                    let end = Point {
                        x: next_num(&tokens, &mut idx) + if is_rel { cur.x } else { 0.0 },
                        y: next_num(&tokens, &mut idx) + if is_rel { cur.y } else { 0.0 },
                    };
                    subpaths[sp_idx].segments.push(PathSegment::Cubic {
                        start: cur,
                        c1,
                        c2,
                        end,
                    });
                    last_cubic_ctrl = Some(c2);
                    last_quad_ctrl = None;
                    cur = end;
                }
                b'Q' => {
                    let sp_idx = ensure_subpath(&mut subpaths, &mut current_subpath_idx, cur);
                    let c = Point {
                        x: next_num(&tokens, &mut idx) + if is_rel { cur.x } else { 0.0 },
                        y: next_num(&tokens, &mut idx) + if is_rel { cur.y } else { 0.0 },
                    };
                    let end = Point {
                        x: next_num(&tokens, &mut idx) + if is_rel { cur.x } else { 0.0 },
                        y: next_num(&tokens, &mut idx) + if is_rel { cur.y } else { 0.0 },
                    };
                    subpaths[sp_idx].segments.push(PathSegment::Quad {
                        start: cur,
                        c,
                        end,
                    });
                    last_quad_ctrl = Some(c);
                    last_cubic_ctrl = None;
                    cur = end;
                }
                b'T' => {
                    let sp_idx = ensure_subpath(&mut subpaths, &mut current_subpath_idx, cur);
                    let c = if last_cmd == b'Q' || last_cmd == b'T' {
                        let prev = last_quad_ctrl.unwrap_or(cur);
                        Point {
                            x: 2.0 * cur.x - prev.x,
                            y: 2.0 * cur.y - prev.y,
                        }
                    } else {
                        cur
                    };
                    let end = Point {
                        x: next_num(&tokens, &mut idx) + if is_rel { cur.x } else { 0.0 },
                        y: next_num(&tokens, &mut idx) + if is_rel { cur.y } else { 0.0 },
                    };
                    subpaths[sp_idx].segments.push(PathSegment::Quad {
                        start: cur,
                        c,
                        end,
                    });
                    last_quad_ctrl = Some(c);
                    last_cubic_ctrl = None;
                    cur = end;
                }
                b'A' => {
                    let sp_idx = ensure_subpath(&mut subpaths, &mut current_subpath_idx, cur);
                    let rx = next_num(&tokens, &mut idx);
                    let ry = next_num(&tokens, &mut idx);
                    let x_axis_rotation = next_num(&tokens, &mut idx);
                    let large_arc_flag = if next_num(&tokens, &mut idx) != 0.0 {
                        1
                    } else {
                        0
                    };
                    let sweep_flag = if next_num(&tokens, &mut idx) != 0.0 {
                        1
                    } else {
                        0
                    };
                    let end = Point {
                        x: next_num(&tokens, &mut idx) + if is_rel { cur.x } else { 0.0 },
                        y: next_num(&tokens, &mut idx) + if is_rel { cur.y } else { 0.0 },
                    };
                    subpaths[sp_idx].segments.push(PathSegment::Arc {
                        start: cur,
                        rx,
                        ry,
                        x_axis_rotation,
                        large_arc_flag,
                        sweep_flag,
                        end,
                    });
                    cur = end;
                    last_cubic_ctrl = None;
                    last_quad_ctrl = None;
                }
                _ => break,
            }
            last_cmd = upper;
        }
    }

    subpaths.retain(|sp| !sp.segments.is_empty());
    subpaths
}

fn write_subpath(out: &mut String, sp: &Subpath) {
    out.push('M');
    push_fmt(out, sp.start.x);
    out.push(' ');
    push_fmt(out, sp.start.y);

    for seg in &sp.segments {
        match *seg {
            PathSegment::Line { end, .. } => {
                out.push('L');
                push_fmt(out, end.x);
                out.push(' ');
                push_fmt(out, end.y);
            }
            PathSegment::Cubic { c1, c2, end, .. } => {
                out.push('C');
                push_fmt(out, c1.x);
                out.push(' ');
                push_fmt(out, c1.y);
                out.push(' ');
                push_fmt(out, c2.x);
                out.push(' ');
                push_fmt(out, c2.y);
                out.push(' ');
                push_fmt(out, end.x);
                out.push(' ');
                push_fmt(out, end.y);
            }
            PathSegment::Quad { c, end, .. } => {
                out.push('Q');
                push_fmt(out, c.x);
                out.push(' ');
                push_fmt(out, c.y);
                out.push(' ');
                push_fmt(out, end.x);
                out.push(' ');
                push_fmt(out, end.y);
            }
            PathSegment::Arc {
                rx,
                ry,
                x_axis_rotation,
                large_arc_flag,
                sweep_flag,
                end,
                ..
            } => {
                out.push('A');
                push_fmt(out, rx);
                out.push(' ');
                push_fmt(out, ry);
                out.push(' ');
                push_fmt(out, x_axis_rotation);
                let _ = write!(out, " {large_arc_flag} {sweep_flag} ");
                push_fmt(out, end.x);
                out.push(' ');
                push_fmt(out, end.y);
            }
        }
    }

    if sp.closed {
        out.push('Z');
    }
}

fn serialize_subpath(sp: &Subpath) -> String {
    let mut out = String::with_capacity(sp.segments.len() * 24 + 16);
    write_subpath(&mut out, sp);
    out
}

fn serialize_subpaths(subpaths: &[Subpath]) -> String {
    let total_segs: usize = subpaths.iter().map(|s| s.segments.len()).sum();
    let mut out = String::with_capacity(total_segs * 24 + subpaths.len() * 16);
    for sp in subpaths {
        write_subpath(&mut out, sp);
    }
    out
}

fn split_single_segment(seg: &PathSegment) -> Option<(PathSegment, PathSegment)> {
    match *seg {
        PathSegment::Line { start, end } => {
            let mid = Point {
                x: (start.x + end.x) * 0.5,
                y: (start.y + end.y) * 0.5,
            };
            Some((
                PathSegment::Line { start, end: mid },
                PathSegment::Line { start: mid, end },
            ))
        }
        PathSegment::Quad { start, c, end } => {
            let m0 = Point {
                x: (start.x + c.x) * 0.5,
                y: (start.y + c.y) * 0.5,
            };
            let m1 = Point {
                x: (c.x + end.x) * 0.5,
                y: (c.y + end.y) * 0.5,
            };
            let mid = Point {
                x: (m0.x + m1.x) * 0.5,
                y: (m0.y + m1.y) * 0.5,
            };
            Some((
                PathSegment::Quad {
                    start,
                    c: m0,
                    end: mid,
                },
                PathSegment::Quad {
                    start: mid,
                    c: m1,
                    end,
                },
            ))
        }
        PathSegment::Cubic { start, c1, c2, end } => {
            let p01 = Point {
                x: (start.x + c1.x) * 0.5,
                y: (start.y + c1.y) * 0.5,
            };
            let p12 = Point {
                x: (c1.x + c2.x) * 0.5,
                y: (c1.y + c2.y) * 0.5,
            };
            let p23 = Point {
                x: (c2.x + end.x) * 0.5,
                y: (c2.y + end.y) * 0.5,
            };
            let p012 = Point {
                x: (p01.x + p12.x) * 0.5,
                y: (p01.y + p12.y) * 0.5,
            };
            let p123 = Point {
                x: (p12.x + p23.x) * 0.5,
                y: (p12.y + p23.y) * 0.5,
            };
            let mid = Point {
                x: (p012.x + p123.x) * 0.5,
                y: (p012.y + p123.y) * 0.5,
            };
            Some((
                PathSegment::Cubic {
                    start,
                    c1: p01,
                    c2: p012,
                    end: mid,
                },
                PathSegment::Cubic {
                    start: mid,
                    c1: p123,
                    c2: p23,
                    end,
                },
            ))
        }
        PathSegment::Arc { .. } => None,
    }
}

#[inline]
fn points_close(a: Point, b: Point) -> bool {
    (a.x - b.x).hypot(a.y - b.y) <= 1e-3
}

fn point_in_polygon(pt: Point, poly: &[Point]) -> bool {
    let n = poly.len();
    if n == 0 {
        return false;
    }
    let mut inside = false;
    let mut j = n - 1;
    for i in 0..n {
        let xi = poly[i].x;
        let yi = poly[i].y;
        let xj = poly[j].x;
        let yj = poly[j].y;
        let intersect =
            (yi > pt.y) != (yj > pt.y) && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
        if intersect {
            inside = !inside;
        }
        j = i;
    }
    inside
}

#[inline]
fn segments_properly_intersect(a1: Point, a2: Point, b1: Point, b2: Point) -> bool {
    let cross = |o: Point, a: Point, b: Point| (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    let d1 = cross(b1, b2, a1);
    let d2 = cross(b1, b2, a2);
    let d3 = cross(a1, a2, b1);
    let d4 = cross(a1, a2, b2);
    ((d1 > 1e-6 && d2 < -1e-6) || (d1 < -1e-6 && d2 > 1e-6))
        && ((d3 > 1e-6 && d4 < -1e-6) || (d3 < -1e-6 && d4 > 1e-6))
}

fn is_valid_internal_diagonal(poly: &[Point], i: usize, j: usize) -> bool {
    let a = poly[i];
    let b = poly[j];
    if points_close(a, b) {
        return false;
    }

    let mid = Point {
        x: (a.x + b.x) * 0.5,
        y: (a.y + b.y) * 0.5,
    };
    if !point_in_polygon(mid, poly) {
        return false;
    }

    let n = poly.len();
    for k in 0..n {
        let k_next = (k + 1) % n;
        if k == i || k_next == i || k == j || k_next == j {
            continue;
        }
        if segments_properly_intersect(a, b, poly[k], poly[k_next]) {
            return false;
        }
    }
    true
}

/// Split a closed subpath into two closed subpaths along a shared chord,
/// targeting `ratio` (e.g. 0.5 for 2-way, 0.333 for first cut of 3-way).
fn split_closed_subpath_in_two(sp: &Subpath, ratio: f64) -> Option<(Subpath, Subpath)> {
    let mut segs = sp.segments.clone();
    let last_end = segs.last().map_or(sp.start, PathSegment::end);
    if !points_close(last_end, sp.start) {
        segs.push(PathSegment::Line {
            start: last_end,
            end: sp.start,
        });
    }

    let n = segs.len();
    if n < 2 {
        return None;
    }

    if n == 2 {
        let s0 = segs[0].start();
        let e0 = segs[0].end();
        let s1 = segs[1].start();
        let e1 = segs[1].end();
        let d0 = (e0.x - s0.x).hypot(e0.y - s0.y);
        let d1 = (e1.x - s1.x).hypot(e1.y - s1.y);
        let target_idx = if d0 >= d1 { 0 } else { 1 };
        if let Some((first, second)) = split_single_segment(&segs[target_idx]) {
            segs.splice(target_idx..=target_idx, [first, second]);
        }
    }

    let m = segs.len();
    if m < 3 {
        return None;
    }

    let vertices: Vec<Point> = segs.iter().map(PathSegment::start).collect();
    let target_span = ((m as f64 * ratio).round() as usize).clamp(1, m - 1);

    let max_dim = vertices.iter().fold(1.0_f64, |acc, v| {
        acc.max((v.x - vertices[0].x).abs() + (v.y - vertices[0].y).abs())
    });

    let mut best_pair: Option<(usize, usize)> = None;
    let mut best_score = f64::INFINITY;

    for i in 0..m {
        for j in (i + 2)..m {
            if i == 0 && j == m - 1 {
                continue;
            }
            if !is_valid_internal_diagonal(&vertices, i, j) {
                continue;
            }

            let actual_span = j - i;
            let diff_a = actual_span.abs_diff(target_span);
            let diff_b = (m - actual_span).abs_diff(target_span);
            let balance_penalty = diff_a.min(diff_b) as f64 / m as f64;
            let dist = (vertices[j].x - vertices[i].x).hypot(vertices[j].y - vertices[i].y);
            let score = balance_penalty * 2.0 + dist / max_dim;

            if score < best_score {
                best_score = score;
                best_pair = Some((i, j));
            }
        }
    }

    let (cut_a, cut_b) = best_pair.unwrap_or((0, target_span.clamp(1, m - 1)));

    let part1_segs = segs[cut_a..cut_b].to_vec();
    let mut part2_segs = Vec::with_capacity(m - (cut_b - cut_a));
    part2_segs.extend_from_slice(&segs[cut_b..]);
    part2_segs.extend_from_slice(&segs[..cut_a]);

    Some((
        Subpath {
            start: segs[cut_a].start(),
            segments: part1_segs,
            closed: true,
        },
        Subpath {
            start: segs[cut_b].start(),
            segments: part2_segs,
            closed: true,
        },
    ))
}

fn split_open_subpath_in_two(sp: &Subpath, ratio: f64) -> Option<(Subpath, Subpath)> {
    let segs = &sp.segments;
    if segs.is_empty() {
        return None;
    }
    if segs.len() == 1 {
        let (first, second) = split_single_segment(&segs[0])?;
        return Some((
            Subpath {
                start: first.start(),
                segments: vec![first],
                closed: false,
            },
            Subpath {
                start: second.start(),
                segments: vec![second],
                closed: false,
            },
        ));
    }

    let cut = ((segs.len() as f64 * ratio).round() as usize).clamp(1, segs.len() - 1);
    let first_segs = segs[..cut].to_vec();
    let second_segs = segs[cut..].to_vec();
    Some((
        Subpath {
            start: first_segs[0].start(),
            segments: first_segs,
            closed: false,
        },
        Subpath {
            start: second_segs[0].start(),
            segments: second_segs,
            closed: false,
        },
    ))
}

fn split_single_subpath(sp: &Subpath, count: usize) -> Option<Vec<Subpath>> {
    let split_two = if sp.closed {
        split_closed_subpath_in_two
    } else {
        split_open_subpath_in_two
    };

    if count == 2 {
        let (a, b) = split_two(sp, 0.5)?;
        return Some(vec![a, b]);
    }

    // 3-way split: cut ~1/3 first, then split the larger ~2/3 piece in half
    let (a, b) = split_two(sp, 1.0 / 3.0)?;
    let larger_first = a.segments.len() > b.segments.len();
    let (target, other) = if larger_first { (a, b) } else { (b, a) };

    let Some((c1, c2)) = split_two(&target, 0.5) else {
        return Some(if larger_first {
            vec![target, other]
        } else {
            vec![other, target]
        });
    };

    Some(if larger_first {
        vec![c1, c2, other]
    } else {
        vec![other, c1, c2]
    })
}

/// Split an SVG path `d` attribute into `count` (2 or 3) valid `d` strings.
/// - If the path has multiple subpaths (>= count), distributes subpaths across groups.
/// - Otherwise splits the largest subpath(s) geometrically (shared chord for closed shapes).
pub fn split_path_data(d: &str, count: u8) -> Option<Vec<String>> {
    if count != 2 && count != 3 {
        return None;
    }
    let count = count as usize;

    let subpaths = parse_subpaths(d);
    if subpaths.is_empty() {
        return None;
    }

    if subpaths.len() >= count {
        let weights: Vec<usize> = subpaths.iter().map(|sp| serialize_subpath(sp).len()).collect();
        let total: usize = weights.iter().sum();
        let mut groups: Vec<&[Subpath]> = Vec::with_capacity(count);
        let mut cursor = 0;

        for g in 0..count {
            let remaining_groups = count - g;
            if remaining_groups == 1 {
                groups.push(&subpaths[cursor..]);
                break;
            }
            let remaining_weight: usize = weights[cursor..].iter().sum();
            let target_weight = remaining_weight as f64 / remaining_groups as f64;
            let mut acc = 0usize;
            let start_idx = cursor;
            while cursor < subpaths.len() - (remaining_groups - 1) {
                acc += weights[cursor];
                cursor += 1;
                if acc as f64 >= target_weight {
                    break;
                }
            }
            if cursor == start_idx {
                cursor += 1;
            }
            groups.push(&subpaths[start_idx..cursor]);
        }

        if total > 0 && groups.len() == count {
            return Some(groups.into_iter().map(serialize_subpaths).collect());
        }
    }

    if subpaths.len() == 1 {
        let parts = split_single_subpath(&subpaths[0], count)?;
        return Some(parts.iter().map(serialize_subpath).collect());
    }

    // 2 subpaths and count == 3: split the larger subpath into 2
    let split_idx = if subpaths[0].segments.len() >= subpaths[1].segments.len() {
        0
    } else {
        1
    };
    let mut split_two = split_single_subpath(&subpaths[split_idx], 2)?;
    if split_two.len() < 2 {
        return None;
    }
    let p2 = split_two.pop()?;
    let p1 = split_two.pop()?;

    let result = if split_idx == 0 {
        vec![
            serialize_subpath(&p1),
            serialize_subpath(&p2),
            serialize_subpath(&subpaths[1]),
        ]
    } else {
        vec![
            serialize_subpath(&subpaths[0]),
            serialize_subpath(&p1),
            serialize_subpath(&p2),
        ]
    };
    Some(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_closed_polygon_into_two_and_three() {
        let square = "M0 0 L100 0 L100 100 L0 100 Z";
        let two = split_path_data(square, 2).expect("2-way split should succeed");
        assert_eq!(two.len(), 2);
        assert!(two.iter().all(|p| p.starts_with('M') && p.ends_with('Z')));

        let hexagon = "M50 0 L100 25 L100 75 L50 100 L0 75 L0 25 Z";
        let three = split_path_data(hexagon, 3).expect("3-way split should succeed");
        assert_eq!(three.len(), 3);
        assert!(three.iter().all(|p| p.starts_with('M') && p.ends_with('Z')));
    }

    #[test]
    fn splits_open_single_cubic_segment() {
        let curve = "M0 0 C30 10 70 90 100 100";
        let parts = split_path_data(curve, 2).expect("single cubic should subdivide");
        assert_eq!(parts.len(), 2);
        assert!(parts[0].contains('C'));
        assert!(parts[1].contains('C'));
    }

    #[test]
    fn splits_multiple_subpaths_and_arc_flags() {
        let multi = "M0 0 L10 10 Z M20 20 A10 10 0 0130 30 Z M40 40 L50 50 Z";
        let parts = split_path_data(multi, 3).expect("3 subpaths should partition cleanly");
        assert_eq!(parts.len(), 3);
        assert!(parts[1].contains("A10 10 0 0 1 30 30"));
    }

    #[test]
    fn rejects_invalid_count_or_empty() {
        assert!(split_path_data("", 2).is_none());
        assert!(split_path_data("M0 0 L10 10", 4).is_none());
    }

    #[test]
    fn splits_open_quadratic_and_polyline_and_relative_commands() {
        let quad = "M0 0 Q50 100 100 0";
        let q_parts = split_path_data(quad, 2).expect("quadratic should split");
        assert_eq!(q_parts.len(), 2);
        assert!(q_parts[0].contains('Q'));
        assert!(q_parts[1].contains('Q'));

        let poly = "M0 0 l20 0 l20 0 l20 0";
        let p_parts = split_path_data(poly, 3).expect("open polyline should split in 3");
        assert_eq!(p_parts.len(), 3);
        assert!(p_parts.iter().all(|p| p.starts_with('M')));

        // Concave L-shape polygon using relative h/v commands
        let l_shape = "m0 0 h100 v40 h-60 v60 h-40 z";
        let l_parts = split_path_data(l_shape, 2).expect("concave L-shape should split");
        assert_eq!(l_parts.len(), 2);
        assert!(l_parts.iter().all(|p| p.ends_with('Z')));
    }
}
