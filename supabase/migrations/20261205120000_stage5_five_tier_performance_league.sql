-- Stage 5: 5-Tier Real Cross-User Performance League Sync
-- Tiers: Novice -> Challenger -> Contender -> Master -> Legend
-- Adds performance-weighted scoring columns and widens tier check constraints safely.

alter table public.student_league_standings
  drop constraint if exists student_league_standings_league_tier_check;

alter table public.student_league_standings
  add constraint student_league_standings_league_tier_check
  check (league_tier in ('novice', 'challenger', 'contender', 'master', 'legend', 'blue', 'silver', 'gold'));

alter table public.student_league_standings
  drop constraint if exists student_league_standings_previous_tier_check;

alter table public.student_league_standings
  add constraint student_league_standings_previous_tier_check
  check (previous_tier in ('unranked', 'novice', 'challenger', 'contender', 'master', 'legend', 'blue', 'silver', 'gold'));

alter table public.student_league_standings
  add column if not exists league_score integer not null default 0 check (league_score >= 0),
  add column if not exists correct_count integer not null default 0 check (correct_count >= 0),
  add column if not exists accuracy_percent integer not null default 0 check (accuracy_percent >= 0 and accuracy_percent <= 100),
  add column if not exists sessions_completed integer not null default 0 check (sessions_completed >= 0),
  add column if not exists active_days_count integer not null default 0 check (active_days_count >= 0),
  add column if not exists consistent_weeks integer not null default 0 check (consistent_weeks >= 0);

update public.student_league_standings
set league_tier = case league_tier
  when 'blue' then 'novice'
  when 'silver' then 'contender'
  when 'gold' then 'legend'
  else league_tier
end
where league_tier in ('blue', 'silver', 'gold');

update public.student_league_standings
set previous_tier = case previous_tier
  when 'blue' then 'novice'
  when 'silver' then 'contender'
  when 'gold' then 'legend'
  else previous_tier
end
where previous_tier in ('blue', 'silver', 'gold');

create index if not exists idx_student_league_standings_tier_score
  on public.student_league_standings (league_tier, league_score desc, updated_at desc);
