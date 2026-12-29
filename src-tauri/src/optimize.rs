use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use svgm_core::{config, parser, serializer, Config, Preset};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct OptimizeOptions {
    pub preserve_ids: bool,
    /// Kept for frontend IPC compatibility; `svgm-core` always preserves `viewBox`.
    #[allow(dead_code)]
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

fn build_config(options: &OptimizeOptions) -> Config {
    let mut pass_overrides = HashMap::new();
    if options.preserve_ids {
        pass_overrides.insert("cleanupIds".to_string(), false);
    }

    Config {
        preset: if options.safe_mode {
            Preset::Safe
        } else {
            Preset::Default
        },
        precision: None,
        pass_overrides,
    }
}

/// Optimize an SVG string using svgm-core with optional presets and multipass convergence.
pub fn optimize_svg_with_options(
    svg_content: &str,
    options: &OptimizeOptions,
) -> Result<OptimizeResult, String> {
    let original_bytes = svg_content.len();
    let cfg = build_config(options);

    let data = if options.multipass {
        svgm_core::optimize_with_config(svg_content, &cfg)
            .map_err(|e| format!("Failed to parse SVG: {e}"))?
            .data
    } else {
        let mut doc = parser::parse(svg_content).map_err(|e| format!("Failed to parse SVG: {e}"))?;
        let passes = config::passes_for_config(&cfg);
        for pass in &passes {
            pass.run(&mut doc);
        }
        serializer::serialize(&doc)
    };

    let optimized_bytes = data.len();
    Ok(OptimizeResult {
        data,
        original_bytes,
        optimized_bytes,
    })
}

/// Optimize an SVG string using svgm-core with default options.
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

    #[test]
    fn handles_style_block_safely() {
        let input = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><style>.st0 { fill: #ff0000; }</style><rect class="st0" width="50" height="50"/></svg>"##;
        let res = optimize_svg(input).expect("style SVG optimization should succeed");
        assert!(res.optimized_bytes < res.original_bytes);
        assert!(res.data.contains("#f00") || res.data.contains("#ff0000") || res.data.contains("red"));
    }
}
