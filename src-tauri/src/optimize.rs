use oxvg_ast::{parse::roxmltree::parse, serialize::Node as _, visitor::Info};
use oxvg_optimiser::Jobs;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct OptimizeOptions {
    pub preserve_ids: bool,
    pub preserve_view_box: bool,
    pub safe_mode: bool,
    pub multipass: bool,
}

impl Default for OptimizeOptions {
    fn default() -> Self {
        Self {
            preserve_ids: false,
            preserve_view_box: true,
            safe_mode: false,
            multipass: true,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OptimizeResult {
    pub data: String,
    pub original_bytes: usize,
    pub optimized_bytes: usize,
}

fn build_jobs(options: &OptimizeOptions) -> Jobs {
    let mut jobs = Jobs::default();
    if options.preserve_ids {
        jobs.cleanup_ids = None;
    }
    if options.preserve_view_box {
        jobs.remove_view_box = None;
    }
    if options.safe_mode {
        jobs.cleanup_ids = None;
        jobs.remove_view_box = None;
        jobs.collapse_groups = None;
        jobs.merge_paths = None;
        jobs.convert_shape_to_path = None;
    }
    jobs
}

fn run_single_pass(svg_content: &str, options: &OptimizeOptions) -> Result<String, String> {
    parse(svg_content, |dom, allocator| {
        let jobs = build_jobs(options);
        jobs.run(dom, &Info::new(allocator))
            .map_err(|e| format!("SVG optimization failed: {e}"))?;
        dom.serialize()
            .map_err(|e| format!("SVG serialization failed: {e}"))
    })
    .map_err(|e| format!("Failed to parse SVG: {e}"))?
}

/// Optimize an SVG string using OXVG with optional presets and multipass convergence.
pub fn optimize_svg_with_options(
    svg_content: &str,
    options: &OptimizeOptions,
) -> Result<OptimizeResult, String> {
    let original_bytes = svg_content.len();
    let mut current = run_single_pass(svg_content, options)?;

    if options.multipass {
        for _ in 0..4 {
            let next = run_single_pass(&current, options)?;
            if next.len() >= current.len() {
                break;
            }
            current = next;
        }
    }

    let optimized_bytes = current.len();
    Ok(OptimizeResult {
        data: current,
        original_bytes,
        optimized_bytes,
    })
}

/// Optimize an SVG string using OXVG with default options.
pub fn optimize_svg(svg_content: &str) -> Result<OptimizeResult, String> {
    optimize_svg_with_options(svg_content, &OptimizeOptions::default())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn optimizes_svg_and_reduces_size() {
        let input = r##"
            <svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">
                <!-- unnecessary comment -->
                <metadata>some metadata</metadata>
                <g>
                    <rect x="0.000" y="0.000" width="100.000" height="100.000" fill="#ffffff" />
                </g>
            </svg>
        "##;
        let res = optimize_svg(input).expect("optimization should succeed");
        assert!(res.optimized_bytes < res.original_bytes);
        assert!(res.data.contains("<svg"));
        assert!(!res.data.contains("unnecessary comment"));
    }

    #[test]
    fn preserves_ids_when_requested() {
        let input = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect id="hero-box" width="100" height="100" fill="#fff"/></svg>"##;
        let opts = OptimizeOptions {
            preserve_ids: true,
            preserve_view_box: true,
            safe_mode: true,
            multipass: false,
        };
        let res = optimize_svg_with_options(input, &opts).expect("safe optimization should succeed");
        assert!(res.data.contains("hero-box"));
        assert!(res.data.contains("viewBox"));
    }

    #[test]
    fn returns_error_on_invalid_xml() {
        let err = optimize_svg("<svg><unclosed>").expect_err("invalid XML should fail");
        assert!(!err.is_empty());
    }
}
