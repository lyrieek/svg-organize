use oxvg_ast::{parse::roxmltree::parse, serialize::Node as _, visitor::Info};
use oxvg_optimiser::Jobs;
use serde::Serialize;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OptimizeResult {
    pub data: String,
    pub original_bytes: usize,
    pub optimized_bytes: usize,
}

fn run_single_pass(svg_content: &str) -> Result<String, String> {
    parse(svg_content, |dom, allocator| {
        let jobs = Jobs::default();
        jobs.run(dom, &Info::new(allocator))
            .map_err(|e| format!("SVG optimization failed: {e}"))?;
        dom.serialize()
            .map_err(|e| format!("SVG serialization failed: {e}"))
    })
    .map_err(|e| format!("Failed to parse SVG: {e}"))?
}

/// Optimize an SVG string using OXVG with multipass convergence.
pub fn optimize_svg(svg_content: &str) -> Result<OptimizeResult, String> {
    let original_bytes = svg_content.len();
    let mut current = run_single_pass(svg_content)?;

    // Multipass: repeat up to 4 additional passes while output keeps shrinking.
    for _ in 0..4 {
        let next = run_single_pass(&current)?;
        if next.len() >= current.len() {
            break;
        }
        current = next;
    }

    let optimized_bytes = current.len();
    Ok(OptimizeResult {
        data: current,
        original_bytes,
        optimized_bytes,
    })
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
    fn returns_error_on_invalid_xml() {
        let err = optimize_svg("<svg><unclosed>").expect_err("invalid XML should fail");
        assert!(!err.is_empty());
    }
}
