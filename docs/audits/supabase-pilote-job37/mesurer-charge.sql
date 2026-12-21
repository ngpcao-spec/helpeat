begin read only;
set local lock_timeout = '350ms';
set local statement_timeout = '4s';

select clock_timestamp() as at,
  (select jsonb_build_object('blk_read',blks_read,'blk_hit',blks_hit,
    'blk_read_ms',blk_read_time,'blk_write_ms',blk_write_time,
    'temp_files',temp_files,'temp_bytes',temp_bytes,'tuples_inserted',tup_inserted,
    'tuples_updated',tup_updated,'tuples_deleted',tup_deleted,'deadlocks',deadlocks,'stats_reset',stats_reset)
    from pg_stat_database where datname=current_database()) as db,
  (select jsonb_build_object('wal_records',wal_records,'wal_bytes',wal_bytes,'wal_fpi',wal_fpi,'stats_reset',stats_reset)
    from pg_stat_wal) as wal,
  (select jsonb_agg(jsonb_build_object('query',btrim(query,' ;'),'calls',calls,
    'exec_ms',round(total_exec_time::numeric,3),'reads',shared_blks_read,'hits',shared_blks_hit,
    'dirtied',shared_blks_dirtied,'written',shared_blks_written,
    'temp_written',temp_blks_written,'wal_bytes',wal_bytes) order by query)
    from extensions.pg_stat_statements where lower(btrim(query,' ;')) in (
      'call private.tick_review_corpus_repairs()','call private.maintain_review_corpora_short_transactions()',
      'select private.maintain_recent_review_corpora_observed()')) as workers,
  (select jsonb_agg(name||'='||setting order by name) from pg_settings
    where name in ('track_io_timing','track_wal_io_timing','block_size','cron.timezone')) as measurement_settings,
  (select stats_reset from extensions.pg_stat_statements_info) as statement_stats_reset;
commit;
