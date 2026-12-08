  create table if not exists public.vigilanza_documents (
    collection text not null,
    document_id text not null,
    body jsonb not null,
    updated_at timestamptz not null default now(),
    updated_by uuid references auth.users(id) on delete set null,
    primary key (collection, document_id),
    constraint vigilanza_documents_collection_check
      check (collection in ('assessments', 'controlResults', 'config', 'programme')),
    constraint vigilanza_documents_body_object
      check (jsonb_typeof(body) = 'object')
  );

  -- Keep assessment IDs stable in the app while making their database IDs private
  -- to the account that created them. These updates also scope existing records.
  update public.vigilanza_documents as c
  set document_id = lower(a.body ->> 'createdBy') || '/' || c.document_id
  from public.vigilanza_documents as a
  where c.collection = 'controlResults'
    and a.collection = 'assessments'
    and a.document_id = c.document_id
    and a.body ->> 'createdBy' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and c.document_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/';

  update public.vigilanza_documents
  set document_id = lower(body ->> 'createdBy') || '/' || document_id
  where collection = 'assessments'
    and body ->> 'createdBy' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and document_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/';

  alter table public.vigilanza_documents enable row level security;

  create or replace function public.vigilanza_current_user_entry()
  returns jsonb
  language sql
  stable
  security definer
  set search_path = pg_catalog, public
  as $$
    select d.body -> 'users' -> lower(auth.jwt() ->> 'email')
    from public.vigilanza_documents as d
    where d.collection = 'config'
      and d.document_id = 'users'
    limit 1
  $$;

  create or replace function public.vigilanza_is_member()
  returns boolean
  language sql
  stable
  security definer
  set search_path = pg_catalog, public
  as $$
    select public.vigilanza_current_user_entry() is not null
  $$;

  create or replace function public.vigilanza_has_role(p_role text)
  returns boolean
  language sql
  stable
  security definer
  set search_path = pg_catalog, public
  as $$
    select coalesce((public.vigilanza_current_user_entry() -> 'roles') ? p_role, false)
  $$;

  create or replace function public.vigilanza_is_admin()
  returns boolean
  language sql
  stable
  security definer
  set search_path = pg_catalog, public
  as $$
    select coalesce((public.vigilanza_current_user_entry() ->> 'admin')::boolean, false)
  $$;

  create or replace function public.vigilanza_is_sample_assessment(p_document_id text)
  returns boolean
  language sql
  stable
  security definer
  set search_path = pg_catalog, public
  as $$
    select public.vigilanza_is_member()
      and p_document_id like auth.uid()::text || '/%'
      and exists (
      select 1
      from public.vigilanza_documents as d
      where d.collection = 'assessments'
        and d.document_id = p_document_id
        and d.body ->> 'sample' = 'true'
    )
  $$;

  revoke all on function public.vigilanza_current_user_entry() from public, anon;
  revoke all on function public.vigilanza_is_member() from public, anon;
  revoke all on function public.vigilanza_has_role(text) from public, anon;
  revoke all on function public.vigilanza_is_admin() from public, anon;
  revoke all on function public.vigilanza_is_sample_assessment(text) from public, anon;
  grant execute on function public.vigilanza_current_user_entry() to authenticated;
  grant execute on function public.vigilanza_is_member() to authenticated;
  grant execute on function public.vigilanza_has_role(text) to authenticated;
  grant execute on function public.vigilanza_is_admin() to authenticated;
  grant execute on function public.vigilanza_is_sample_assessment(text) to authenticated;

  create or replace function public.vigilanza_guard_document()
  returns trigger
  language plpgsql
  set search_path = pg_catalog, public
  as $$
  declare
    v_old_status text;
    v_new_status text;
    v_assessment_status text;
    v_changed_keys text[];
    v_actor_email text := lower(auth.jwt() ->> 'email');
  begin
    if auth.uid() is null and current_user in ('postgres', 'supabase_admin') then
      if tg_op = 'DELETE' then return old; else return new; end if;
    end if;

    if tg_op <> 'DELETE' then
      if current_setting('vigilanza.importing', true) = 'true' then
        if new.collection in ('assessments', 'controlResults')
          and new.document_id not like auth.uid()::text || '/%' then
          raise exception 'You can only import your own private records' using errcode = '42501';
        end if;
        new.updated_at := now();
        new.updated_by := auth.uid();
        return new;
      end if;

      if current_setting('vigilanza.registering', true) = 'true'
        and new.collection = 'config'
        and new.document_id = 'users'
        and current_user in ('postgres', 'supabase_admin') then
        new.updated_at := now();
        new.updated_by := auth.uid();
        return new;
      end if;
    end if;

    if tg_op = 'DELETE' then
      if old.collection in ('assessments', 'controlResults')
        and old.document_id not like auth.uid()::text || '/%' then
        raise exception 'You can only change your own private records' using errcode = '42501';
      end if;
    elsif new.collection in ('assessments', 'controlResults')
      and new.document_id not like auth.uid()::text || '/%' then
      raise exception 'You can only change your own private records' using errcode = '42501';
    end if;

    if public.vigilanza_is_admin() then
      if tg_op <> 'DELETE' then
        new.updated_at := now();
        new.updated_by := auth.uid();
        return new;
      end if;
      return old;
    end if;

    if tg_op = 'DELETE' then
      raise exception 'Only administrators can delete shared records' using errcode = '42501';
    end if;

    if tg_op = 'INSERT' then
      if new.collection = 'controlResults' then
        select d.body ->> 'status'
        into v_assessment_status
        from public.vigilanza_documents as d
        where d.collection = 'assessments'
          and d.document_id = new.document_id;
      end if;

      if new.collection = 'assessments'
        and public.vigilanza_has_role('business')
        and new.body ->> 'createdBy' = auth.uid()::text then
        new.updated_at := now();
        new.updated_by := auth.uid();
        return new;
      end if;

      if new.collection = 'controlResults'
        and (
          (public.vigilanza_has_role('tester')
            and v_assessment_status = 'Ready for testing')
          or (public.vigilanza_has_role('business') and public.vigilanza_is_sample_assessment(new.document_id))
        ) then
        new.updated_at := now();
        new.updated_by := auth.uid();
        return new;
      end if;

      if new.collection = 'programme' and public.vigilanza_has_role('tester') then
        new.updated_at := now();
        new.updated_by := auth.uid();
        return new;
      end if;

      raise exception 'Your role cannot create this record' using errcode = '42501';
    end if;

    if old.collection <> new.collection or old.document_id <> new.document_id then
      raise exception 'Document identity cannot be changed' using errcode = '42501';
    end if;

    if new.collection = 'controlResults'
      and public.vigilanza_has_role('tester')
      and exists (
        select 1
        from public.vigilanza_documents as d
        where d.collection = 'assessments'
          and d.document_id = new.document_id
          and d.body ->> 'status' = 'Ready for testing'
      ) then
      new.updated_at := now();
      new.updated_by := auth.uid();
      return new;
    end if;

    if new.collection = 'programme' and public.vigilanza_has_role('tester') then
      new.updated_at := now();
      new.updated_by := auth.uid();
      return new;
    end if;

    if new.collection <> 'assessments' then
      raise exception 'Only administrators can change configuration records' using errcode = '42501';
    end if;

    select coalesce(array_agg(k), array[]::text[])
    into v_changed_keys
    from (
      select key as k from jsonb_object_keys(coalesce(old.body, '{}'::jsonb)) as old_keys(key)
      union
      select key as k from jsonb_object_keys(coalesce(new.body, '{}'::jsonb)) as new_keys(key)
    ) as keys
    where old.body -> k is distinct from new.body -> k;

    v_old_status := old.body ->> 'status';
    v_new_status := new.body ->> 'status';

    if 'archived' = any(v_changed_keys) then
      if public.vigilanza_has_role('reviewer')
        and (
          not (new.body ? 'archived')
          or lower(new.body #>> '{archived,id}') = v_actor_email
        )
        and v_changed_keys <@ array['archived', 'history', 'audit', 'updatedAt']::text[] then
        new.updated_at := now();
        new.updated_by := auth.uid();
        return new;
      end if;
      raise exception 'Only reviewers can archive or restore assessments' using errcode = '42501';
    end if;

    if public.vigilanza_has_role('business')
      and v_old_status in ('Draft', 'Returned')
      and v_new_status in ('Draft', 'Returned', 'Ready for testing')
      and (v_new_status <> 'Ready for testing' or lower(new.body #>> '{people,preparer,id}') = v_actor_email)
      and ('people' <> all(v_changed_keys) or v_new_status = 'Ready for testing')
      and v_changed_keys <@ array['header', 'mat', 'matNotes', 'appl', 'applNotes', 'residualInfo', 'status', 'history', 'audit', 'people', 'summary', 'updatedAt', 'methodVersion']::text[] then
      new.updated_at := now();
      new.updated_by := auth.uid();
      return new;
    end if;

    if public.vigilanza_has_role('tester')
      and v_old_status = 'Ready for testing'
      and v_new_status in ('Ready for testing', 'Ready for review')
      and (
        ('people' <> all(v_changed_keys))
        or (
          v_new_status = 'Ready for review'
          and lower(new.body #>> '{people,tester,id}') = v_actor_email
          and lower(coalesce(old.body #>> '{people,preparer,id}', '')) <> v_actor_email
        )
      )
      and v_changed_keys <@ array['status', 'history', 'audit', 'people', 'summary', 'updatedAt']::text[] then
      new.updated_at := now();
      new.updated_by := auth.uid();
      return new;
    end if;

    if public.vigilanza_has_role('reviewer')
      and (
        (v_old_status = 'Ready for review' and v_new_status in ('Ready for review', 'Approved', 'Returned'))
        or (v_old_status = 'Approved' and v_new_status = 'Draft')
      )
      and (
        v_new_status not in ('Approved', 'Returned')
        or (
          lower(coalesce(old.body #>> '{people,preparer,id}', '')) <> v_actor_email
          and lower(coalesce(old.body #>> '{people,tester,id}', '')) <> v_actor_email
          and (v_new_status <> 'Approved' or lower(new.body #>> '{people,approver,id}') = v_actor_email)
        )
      )
      and (
        'people' <> all(v_changed_keys)
        or (
          lower(coalesce(new.body #>> '{people,preparer,id}', '')) = lower(coalesce(old.body #>> '{people,preparer,id}', ''))
          and lower(coalesce(new.body #>> '{people,tester,id}', '')) = lower(coalesce(old.body #>> '{people,tester,id}', ''))
          and (
            (v_old_status = 'Ready for review' and v_new_status = 'Approved'
              and lower(new.body #>> '{people,approver,id}') = v_actor_email)
            or (v_old_status = 'Approved' and v_new_status = 'Draft'
              and new.body #> '{people,approver}' is null)
          )
        )
      )
      and v_changed_keys <@ array['status', 'history', 'audit', 'people', 'summary', 'updatedAt', 'residualInfo', 'methodSnapshot', 'progSnapshot', 'methodVersion']::text[] then
      new.updated_at := now();
      new.updated_by := auth.uid();
      return new;
    end if;

    raise exception 'Your role cannot make this assessment change' using errcode = '42501';
  end;
  $$;

  drop trigger if exists vigilanza_guard_document on public.vigilanza_documents;
  create trigger vigilanza_guard_document
  before insert or update or delete on public.vigilanza_documents
  for each row execute function public.vigilanza_guard_document();

  drop policy if exists "Members can read shared documents" on public.vigilanza_documents;
  create policy "Members can read shared documents"
  on public.vigilanza_documents for select to authenticated
  using (
    public.vigilanza_is_member()
    and (
      collection not in ('assessments', 'controlResults')
      or document_id like auth.uid()::text || '/%'
    )
  );

  drop policy if exists "Roles can create allowed documents" on public.vigilanza_documents;
  create policy "Roles can create allowed documents"
  on public.vigilanza_documents for insert to authenticated
  with check (
    (
      collection not in ('assessments', 'controlResults')
      or document_id like auth.uid()::text || '/%'
    )
    and (
      public.vigilanza_is_admin()
      or (
        collection = 'assessments'
        and public.vigilanza_has_role('business')
        and body ->> 'createdBy' = auth.uid()::text
      )
      or (
        collection = 'controlResults'
        and (
          public.vigilanza_has_role('tester')
          or (public.vigilanza_has_role('business') and public.vigilanza_is_sample_assessment(document_id))
        )
      )
      or (collection = 'programme' and public.vigilanza_has_role('tester'))
    )
  );

  drop policy if exists "Members can update shared documents" on public.vigilanza_documents;
  create policy "Members can update shared documents"
  on public.vigilanza_documents for update to authenticated
  using (
    public.vigilanza_is_member()
    and (
      collection not in ('assessments', 'controlResults')
      or document_id like auth.uid()::text || '/%'
    )
  )
  with check (
    public.vigilanza_is_member()
    and (
      collection not in ('assessments', 'controlResults')
      or document_id like auth.uid()::text || '/%'
    )
  );

  drop policy if exists "Administrators can delete shared documents" on public.vigilanza_documents;
  create policy "Administrators can delete shared documents"
  on public.vigilanza_documents for delete to authenticated
  using (
    public.vigilanza_is_admin()
    and (
      collection not in ('assessments', 'controlResults')
      or document_id like auth.uid()::text || '/%'
    )
  );

  create or replace function public.import_vigilanza_documents(p_documents jsonb)
  returns integer
  language plpgsql
  security definer
  set search_path = pg_catalog, public
  as $$
  declare
    v_doc jsonb;
    v_collection text;
    v_document_id text;
    v_source_id text;
    v_body jsonb;
    v_existing jsonb;
    v_imported integer := 0;
  begin
    if auth.uid() is null then
      raise exception 'Sign in before importing browser data' using errcode = '42501';
    end if;
    if p_documents is null or jsonb_typeof(p_documents) <> 'array' then
      raise exception 'Import payload must be an array' using errcode = '22023';
    end if;

    perform set_config('vigilanza.importing', 'true', true);

    for v_doc in select value from jsonb_array_elements(p_documents)
    loop
      v_collection := v_doc ->> 'collection';
      v_document_id := v_doc ->> 'document_id';
      v_source_id := v_document_id;
      v_body := v_doc -> 'body';

      if v_collection is null
        or v_collection not in ('assessments', 'controlResults', 'config', 'programme')
        or coalesce(v_document_id, '') = ''
        or jsonb_typeof(v_body) is distinct from 'object' then
        raise exception 'Invalid document in import payload' using errcode = '22023';
      end if;

      if v_collection in ('assessments', 'controlResults') then
        if v_collection = 'assessments' and v_body ->> 'createdBy' is distinct from auth.uid()::text then
          continue;
        end if;
        if v_collection = 'controlResults'
          and not exists (
            select 1
            from public.vigilanza_documents as a
            where a.collection = 'assessments'
              and a.document_id = auth.uid()::text || '/' || v_source_id
          )
          and not exists (
            select 1
            from jsonb_array_elements(p_documents) as batch(entry)
            where batch.entry ->> 'collection' = 'assessments'
              and batch.entry ->> 'document_id' = v_source_id
              and batch.entry -> 'body' ->> 'createdBy' = auth.uid()::text
          ) then
          continue;
        end if;
        v_document_id := auth.uid()::text || '/' || v_source_id;
      elsif not public.vigilanza_is_admin() then
        continue;
      end if;

      if v_collection = 'config' and v_document_id = 'users' then
        select body into v_existing
        from public.vigilanza_documents
        where collection = 'config' and document_id = 'users'
        for update;
        if v_existing is not null then
          update public.vigilanza_documents as d
          set body = jsonb_set(
            jsonb_set(
              v_existing,
              '{users}',
              coalesce(v_body -> 'users', '{}'::jsonb) || coalesce(v_existing -> 'users', '{}'::jsonb),
              true
            ),
            '{log}',
            coalesce(v_existing -> 'log', '[]'::jsonb) ||
              coalesce((
                select jsonb_agg(local_log.entry)
                from jsonb_array_elements(coalesce(v_body -> 'log', '[]'::jsonb)) as local_log(entry)
                where not coalesce(v_existing -> 'log', '[]'::jsonb) @> jsonb_build_array(local_log.entry)
              ), '[]'::jsonb),
            true
          ),
          updated_at = now(),
          updated_by = auth.uid()
          where d.collection = 'config' and d.document_id = 'users';
          v_imported := v_imported + 1;
        end if;
      else
        insert into public.vigilanza_documents (collection, document_id, body, updated_by)
        values (v_collection, v_document_id, v_body, auth.uid())
        on conflict (collection, document_id) do nothing;
        if found then v_imported := v_imported + 1; end if;
      end if;
    end loop;

    perform set_config('vigilanza.importing', 'false', true);
    return v_imported;
  end;
  $$;

  revoke all on function public.import_vigilanza_documents(jsonb) from public, anon;
  grant execute on function public.import_vigilanza_documents(jsonb) to authenticated;

  revoke all on public.vigilanza_documents from public, anon;
  grant usage on schema public to authenticated;
  grant select, insert, update, delete on public.vigilanza_documents to authenticated;

  create or replace function public.vigilanza_register_new_user()
  returns trigger
  language plpgsql
  security definer
  set search_path = pg_catalog, public
  as $$
  declare
    v_email text := lower(coalesce(new.email, ''));
    v_name text := coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      'New user'
    );
    v_entry jsonb;
  begin
    if v_email = '' then
      return new;
    end if;

    perform set_config('vigilanza.registering', 'true', true);

    v_entry := jsonb_build_object(
      'name', v_name,
      'roles', jsonb_build_array('business'),
      'admin', false
    );

    insert into public.vigilanza_documents (collection, document_id, body)
    values (
      'config',
      'users',
      jsonb_build_object('users', jsonb_build_object(v_email, v_entry), 'log', '[]'::jsonb)
    )
    on conflict (collection, document_id) do update
    set body = jsonb_set(
      coalesce(vigilanza_documents.body, '{}'::jsonb),
      '{users}',
      coalesce(vigilanza_documents.body -> 'users', '{}'::jsonb)
        || jsonb_build_object(
          v_email,
          coalesce(vigilanza_documents.body #> array['users', v_email], v_entry)
        ),
      true
    ),
    updated_at = now();

    perform set_config('vigilanza.registering', 'false', true);
    return new;
  end;
  $$;

  revoke all on function public.vigilanza_register_new_user() from public, anon, authenticated;
  drop trigger if exists vigilanza_auth_user_created on auth.users;
  create trigger vigilanza_auth_user_created
  after insert on auth.users
  for each row execute function public.vigilanza_register_new_user();

  do $$
  begin
    alter publication supabase_realtime add table public.vigilanza_documents;
  exception
    when duplicate_object then null;
  end
  $$;

  -- After running this script, replace the email and name below and run the
  -- INSERT once in the SQL editor to bootstrap the first workspace administrator.
  -- Do not run this seed from the public app.
  -- insert into public.vigilanza_documents (collection, document_id, body)
  -- values (
  --   'config',
  --   'users',
  --   jsonb_build_object(
  --     'users',
  --     jsonb_build_object(
  --       lower('your-login-email@example.com'),
  --       jsonb_build_object(
  --         'name', 'Your Name',
  --         'roles', jsonb_build_array('business', 'tester', 'reviewer'),
  --         'admin', true
  --       )
  --     ),
  --     'log', '[]'::jsonb
  --   )
  -- );
