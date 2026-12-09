//! Token 用量报表：按来源、日期范围、文件夹与模型筛选，按日 / 周 / 月 / 来源分组，口径与
//! 概览统计相同（全局去重后的调用，fork/resume 复制的调用只计一次）。

use crate::indexer::{event_cost, event_price_is_approximate, project_name, AppIndex};
use crate::models::*;
use crate::parser::UsageEntry;
use chrono::{Datelike, Duration, Local, TimeZone};
use std::collections::{HashMap, HashSet};

impl UsageTotals {
    fn add(&mut self, event: &UsageEntry, cost: Option<f64>) {
        let usage = event.usage;
        let tokens = usage.total_tokens_including_cache();
        self.uncached_input += usage.uncached_input;
        self.cache_read += usage.cache_read;
        self.cache_creation += usage.cache_creation;
        self.cache_creation_1h += usage.cache_creation_1h;
        self.output += usage.output;
        self.reasoning_output += usage.reasoning_output;
        self.total_tokens_including_cache += tokens;
        self.messages += 1;
        if event.estimated {
            self.estimated_tokens += tokens;
        }
        match cost {
            Some(value) => {
                self.est_cost_usd += value;
                if event_price_is_approximate(event) {
                    self.approx_price_tokens += tokens;
                }
            }
            None => self.unknown_model_tokens += tokens,
        }
    }
}

/// Sums per source and per (source, model) next to the row's total.
#[derive(Default)]
struct Group {
    totals: UsageTotals,
    by_agent: HashMap<Agent, UsageTotals>,
    by_model: HashMap<(Agent, String), UsageTotals>,
}

impl Group {
    fn add(&mut self, event: &UsageEntry, cost: Option<f64>) {
        self.totals.add(event, cost);
        self.by_agent
            .entry(event.agent)
            .or_default()
            .add(event, cost);
        self.by_model
            .entry((event.agent, event.model.clone()))
            .or_default()
            .add(event, cost);
    }

    fn into_row(self, key: String) -> UsageReportRow {
        UsageReportRow {
            key,
            totals: self.totals,
            by_agent: agent_slices(self.by_agent),
            by_model: model_slices(self.by_model),
        }
    }
}

fn agent_slices(map: HashMap<Agent, UsageTotals>) -> Vec<UsageSlice> {
    let mut slices: Vec<UsageSlice> = map
        .into_iter()
        .map(|(agent, totals)| UsageSlice {
            agent,
            model: None,
            totals,
        })
        .collect();
    sort_slices(&mut slices);
    slices
}

fn model_slices(map: HashMap<(Agent, String), UsageTotals>) -> Vec<UsageSlice> {
    let mut slices: Vec<UsageSlice> = map
        .into_iter()
        .map(|((agent, model), totals)| UsageSlice {
            agent,
            model: Some(model),
            totals,
        })
        .collect();
    sort_slices(&mut slices);
    slices
}

/// Most tokens first; ties in source order, then by model name.
fn sort_slices(slices: &mut [UsageSlice]) {
    slices.sort_by(|left, right| {
        right
            .totals
            .total_tokens_including_cache
            .cmp(&left.totals.total_tokens_including_cache)
            .then_with(|| left.agent.cmp(&right.agent))
            .then_with(|| left.model.cmp(&right.model))
    });
}

/// The row key of a call under `period`, in local time.
fn period_key(period: UsagePeriod, agent: Agent, timestamp: i64) -> Option<String> {
    if period == UsagePeriod::Agent {
        return Some(agent.as_str().to_string());
    }
    let time = Local.timestamp_millis_opt(timestamp).single()?;
    let date = time.date_naive();
    Some(match period {
        UsagePeriod::Day => date.format("%Y-%m-%d").to_string(),
        UsagePeriod::Week => {
            let monday = date - Duration::days(i64::from(date.weekday().num_days_from_monday()));
            monday.format("%Y-%m-%d").to_string()
        }
        UsagePeriod::Month => date.format("%Y-%m").to_string(),
        UsagePeriod::Agent => unreachable!(),
    })
}

/// Build the report from the index's unique calls. `range` is an inclusive millisecond window.
pub fn build_report(
    index: &AppIndex,
    query: &UsageReportQuery,
    range: Option<(i64, i64)>,
) -> UsageReport {
    report_from_events(&index.usage_events, query, range)
}

fn report_from_events(
    events: &[UsageEntry],
    query: &UsageReportQuery,
    range: Option<(i64, i64)>,
) -> UsageReport {
    let agents: HashSet<Agent> = query.agents.iter().copied().collect();
    let project = query.project.as_deref().filter(|value| !value.is_empty());
    let model = query.model.as_deref();

    let mut total = Group::default();
    let mut rows: HashMap<String, Group> = HashMap::new();
    let mut projects: HashMap<&str, u64> = HashMap::new();
    let mut models: HashMap<&str, (HashSet<Agent>, u64)> = HashMap::new();

    for event in events {
        if !agents.is_empty() && !agents.contains(&event.agent) {
            continue;
        }
        if let Some((start, end)) = range {
            if event.timestamp < start || event.timestamp > end {
                continue;
            }
        }
        let tokens = event.usage.total_tokens_including_cache();
        // Filter choices ignore their own filter, so another choice stays reachable.
        if !event.project.is_empty() {
            *projects.entry(event.project.as_str()).or_default() += tokens;
        }
        if project.is_some_and(|project| event.project != project) {
            continue;
        }
        let entry = models.entry(event.model.as_str()).or_default();
        entry.0.insert(event.agent);
        entry.1 += tokens;
        if model.is_some_and(|model| event.model != model) {
            continue;
        }
        let Some(key) = period_key(query.period, event.agent, event.timestamp) else {
            continue;
        };
        let cost = event_cost(event);
        total.add(event, cost);
        rows.entry(key).or_default().add(event, cost);
    }

    let mut rows: Vec<UsageReportRow> = rows
        .into_iter()
        .map(|(key, group)| group.into_row(key))
        .collect();
    if query.period == UsagePeriod::Agent {
        rows.sort_by(|left, right| {
            right
                .totals
                .total_tokens_including_cache
                .cmp(&left.totals.total_tokens_including_cache)
                .then_with(|| left.key.cmp(&right.key))
        });
    } else {
        rows.sort_by(|left, right| left.key.cmp(&right.key));
    }

    let mut projects: Vec<UsageProjectOption> = projects
        .into_iter()
        .map(|(path, total_tokens)| UsageProjectOption {
            name: project_name(path),
            path: path.to_string(),
            total_tokens,
        })
        .collect();
    projects.sort_by(|left, right| {
        right
            .total_tokens
            .cmp(&left.total_tokens)
            .then_with(|| left.path.cmp(&right.path))
    });
    let mut models: Vec<UsageModelOption> = models
        .into_iter()
        .map(|(model, (agents, total_tokens))| {
            let mut agents: Vec<Agent> = agents.into_iter().collect();
            agents.sort();
            UsageModelOption {
                model: model.to_string(),
                agents,
                total_tokens,
            }
        })
        .collect();
    models.sort_by(|left, right| {
        right
            .total_tokens
            .cmp(&left.total_tokens)
            .then_with(|| left.model.cmp(&right.model))
    });

    UsageReport {
        totals: total.totals,
        by_agent: agent_slices(total.by_agent),
        rows,
        projects,
        models,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn event(agent: Agent, model: &str, project: &str, day: u32, tokens: u64) -> UsageEntry {
        let timestamp = Local
            .with_ymd_and_hms(2026, 12, day, 12, 0, 0)
            .single()
            .unwrap()
            .timestamp_millis();
        UsageEntry {
            agent,
            dedup_key: format!("{agent:?}:{model}:{day}:{tokens}"),
            model: model.to_string(),
            timestamp,
            project: project.to_string(),
            usage: NormalizedUsage {
                uncached_input: tokens,
                output: tokens,
                ..NormalizedUsage::default()
            },
            effort: None,
            estimated: false,
            overhead_missing: false,
            cache_miss: false,
            recorded_cost_usd: None,
        }
    }

    fn sample() -> Vec<UsageEntry> {
        vec![
            // Monday 2026-12-07 and Wednesday 2026-12-09 share a week; 2026-11-30 is the week
            // before.
            event(Agent::Claude, "claude-sonnet-4-5", "/work/app", 7, 100),
            event(Agent::DeepSeek, "deepseek-flash", "/work/app", 7, 50),
            event(Agent::DeepSeek, "deepseek-v4-pro", "/work/lib", 9, 30),
            event(Agent::Codex, "mystery-model", "/work/lib", 9, 10),
            event(Agent::Grok, "grok-4.7", "", 1, 5),
        ]
    }

    #[test]
    fn periods_group_by_local_day_week_month_and_source() {
        let events = sample();
        let report = |period| {
            report_from_events(
                &events,
                &UsageReportQuery {
                    period,
                    ..UsageReportQuery::default()
                },
                None,
            )
        };
        let days = report(UsagePeriod::Day);
        let keys: Vec<&str> = days.rows.iter().map(|row| row.key.as_str()).collect();
        assert_eq!(keys, vec!["2026-12-01", "2026-12-07", "2026-12-09"]);
        assert_eq!(days.totals.messages, 5);
        assert_eq!(days.totals.total_tokens_including_cache, 390);
        // The unpriced model's tokens are reported apart from the known cost.
        assert_eq!(days.totals.unknown_model_tokens, 20);

        let weeks = report(UsagePeriod::Week);
        let keys: Vec<&str> = weeks.rows.iter().map(|row| row.key.as_str()).collect();
        assert_eq!(keys, vec!["2026-11-30", "2026-12-07"]);
        let week = &weeks.rows[1];
        assert_eq!(week.totals.messages, 4);
        assert_eq!(week.by_agent[0].agent, Agent::Claude);
        assert_eq!(week.by_model.len(), 4);

        let months = report(UsagePeriod::Month);
        assert_eq!(months.rows.len(), 1);
        assert_eq!(months.rows[0].key, "2026-12");

        let agents = report(UsagePeriod::Agent);
        let keys: Vec<&str> = agents.rows.iter().map(|row| row.key.as_str()).collect();
        assert_eq!(keys, vec!["claude", "deepseek", "codex", "grok"]);
        assert_eq!(agents.by_agent[1].agent, Agent::DeepSeek);
        assert_eq!(agents.by_agent[1].totals.total_tokens_including_cache, 160);
    }

    #[test]
    fn filters_narrow_the_rows_and_choices_ignore_their_own_filter() {
        let events = sample();
        let report = report_from_events(
            &events,
            &UsageReportQuery {
                agents: vec![Agent::DeepSeek, Agent::Codex],
                project: Some("/work/lib".to_string()),
                model: Some("deepseek-v4-pro".to_string()),
                period: UsagePeriod::Day,
                ..UsageReportQuery::default()
            },
            None,
        );
        assert_eq!(report.totals.messages, 1);
        assert_eq!(report.totals.total_tokens_including_cache, 60);
        assert!(report.totals.est_cost_usd > 0.0);
        // Folder choices come from the selected sources, whatever folder is chosen.
        let folders: Vec<&str> = report.projects.iter().map(|p| p.path.as_str()).collect();
        assert_eq!(folders, vec!["/work/app", "/work/lib"]);
        // Model choices come from the chosen folder, whatever model is chosen.
        let models: Vec<&str> = report.models.iter().map(|m| m.model.as_str()).collect();
        assert_eq!(models, vec!["deepseek-v4-pro", "mystery-model"]);

        let start = Local
            .with_ymd_and_hms(2026, 12, 8, 0, 0, 0)
            .single()
            .unwrap()
            .timestamp_millis();
        let ranged = report_from_events(
            &events,
            &UsageReportQuery::default(),
            Some((start, i64::MAX)),
        );
        assert_eq!(ranged.totals.messages, 2);
    }
}
