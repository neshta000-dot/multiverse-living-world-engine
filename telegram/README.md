# MULTIVERSE LIVING WORLD — Telegram V1.0.4
## 2026-12-14 — этап 2: предыгровая анкета и серверные сохранения
- Согласие 18+ на хранение данных до записи персональной строки.
- D1: отдельная запись по Telegram ID, серверная проверка отправителя и приватного чата, подготовленные SQL-запросы, ревизии и защита от повторных мутаций/старых кнопок.
- Анкета из 8 разделов: обязательные имя, возраст 18+, мир; ручные ответы, предварительный просмотр, подтверждение анкеты без старта.
- 7 пунктов главного меню, настройки только личных предпочтений, подтверждение изменений.
- Архив: до 5 снимков анкеты и настроек; загрузка после подтверждения; экспорт JSON; отзыв согласия и удаление активных записей. Экспорт пока не является официальным переносимым сохранением схемы 4.
- Только Stable, источник закреплён; проверяются фактические SHA-256 официального пакета и конфигурации V1.0.4, 9 модулей и 160 параметров. Проверка при /update после согласия, локальная информация о сборке при /menu и /continue; при недоступности GitHub проверяется встроенный пакет из checkout, подготовленный при сборке. Это не подтверждает наличие или отсутствие более свежего релиза. Новые версии допускаются только после проверки контракта адаптера; режим обновления учитывается при переносе.
- Закрытая настройка: /setup недоступен без SETUP_SECRET. Токен Telegram не меняется. AI binding сохранён; Llama 3.3 70B успешно проверена ранее.
- **История не запускается:** боевой движок, генерация событий/NPC, развитая память событий и проверка совместимости способностей, полноценная реализация 48 команд, миграции сохранения схемы 4 и откат правил относятся к следующим этапам. Система хранит только предыгровые данные; AI не вызывается при заполнении анкеты. Лимит 700 символов на раздел и 5 снимков — временные ограничения адаптера.

## Развёртывание
Cloudflare Workers & Pages → multiverse-living-world → Settings → Builds: репозиторий neshta000-dot/multiverse-living-world-engine, ветка main, root directory telegram; npm test; npx wrangler deploy. Сохраняйте привязки AI и DB, секрет TELEGRAM_BOT_TOKEN. Preview builds рекомендуется выключить. Для публичного бота не включать логи содержимого сообщений или запросов. D1 создаёт таблицу mlw_players_v1 автоматически при обработке первого личного сообщения; данные согласившегося игрока записываются только после явного выбора согласия.
Для повторной установки вебхука при необходимости временно создаётся SETUP_SECRET (случайный пароль минимум 24 символа), используется /setup, затем секрет удаляется. Никогда не отправляйте токены в GitHub.

## Конфиденциальность
Telegram и Cloudflare обрабатывают данные по своим правилам. Владелец аккаунта Cloudflare имеет технический доступ к D1. Нет сбора аналитики приложением, игровых данных в репозитории или журналов содержимого. Удаление через /delete_data удаляет активные записи приложения; сообщения Telegram и резервные копии провайдеров не удаляются этой командой. Перед публичным запуском игровой генерации необходимо дополнить уведомление о фактической обработке текста нейросетью и проверить политикам актуального сервиса.

## Проверка
npm test (Node.js 24+) сначала запускает build-stable.js, который проверяет файлы релиза в checkout, создаёт stable-bundle.js и включает его в Worker при развёртывании. Встроенная копия не заменяет проверку свежести GitHub. При изменении Stable новый проверенный пакет требует отдельного совместимого выпуска Telegram-адаптера. Затем npm test использует настоящую локальную SQLite и имитацию Telegram API, AI и D1 binding; проверяет согласие, отсутствие сохранений до согласия, изоляцию игроков, анкету, подтверждение, экспорт, удаление, устаревшие кнопки, отказ от непроверенных обновлений и реальные хеши текущего пакета. Облачное развёртывание и проверка D1 выполняются отдельно.

## Централизованные релизы и переходы Telegram
- GitHub `main` → Cloudflare Builds (команда `npm test`) → один Worker для всех игроков. На этапе сборки сверяются закреплённые хеши, канал Stable, тип релиза и правила CORE LOCK. Проверка из Telegram может использовать встроенную копию; она не означает, что подтверждена свежесть GitHub в реальном времени.
- `release-policy.js` — проверенный контракт адаптера. При новом релизе сопровождающий проверяет совместимость, указывает утверждённую версию, последовательность, SHA-256, тип релиза и прямой путь миграции. Сборка сверяет его с официальным манифестом/описанием миграции. Неподдерживаемая версия не применяется; новый Stable может быть объявлен без установки. Сейчас активна V1.0.4, реального нового релиза нет.
- Telegram поддерживает только проверенный прямой перенос предыгровой схемы 1 → 1. Полные игровые сохранения схемы 4, цепочки пропущенных релизов и откат движка пока не поддерживаются. Никакие загруженные инструкции миграции не исполняются как код.
- Автоматический режим переносит совместимые данные на следующем взаимодействии, только если релиз разрешает это; полуавтоматический предлагает подтверждение; ручной — только по запросу. MAJOR и любые обязательные подтверждения нельзя обойти настройкой. Кнопка подтверждения привязана к конкретной версии и ревизии игрока.
- В той же атомарной записи D1 создаётся резервная копия полного игрового состояния перед переносом. Обычные сохранения остаются. До пяти миграционных копий; при заполнении переход блокируется, пока игрок не экспортирует данные и явно не удалит старейшую копию в архиве. Копии входят в экспорт и удаляются вместе с записью по /delete_data.
- Уведомления в чате показываются при следующем взаимодействии. Отдельно игрок может включить фоновые уведомления в «Обновлениях»; по умолчанию они выключены. Cron `*/15 * * * *` проверяет локальный манифест сборки и отправляет до 20 уведомлений за цикл только согласившимся игрокам; один раз на версию. Доставка не гарантирована (Telegram может быть недоступен, бот заблокирован); при ошибке сообщение не повторяется автоматически. Не используется для запуска сюжета.
- Тесты используют синтетические будущие версии исключительно в локальной SQLite, проверяют автоматический и ручной переход, подтверждение MAJOR, устаревшие кнопки, отсутствие миграции при повреждённом пакете, сохранение анкеты и снимков, подписку и защиту от повторной отправки. Настоящих сообщений игрокам при тестах нет.

### Persistent memory (Telegram adapter, V1.0.4)
Consent-gated D1 player state now contains the eight memory layers required by
the official memory schema. Confirmed profile entries are versioned statements
(`reported`), not in-world events. Older rows are initialized from confirmed
profile fields only; no missing facts, NPCs, dates or chronology are invented.
`/memory`, `/journal`, `/timeline`, `/npc`, `/relations`, `/world`,
`/recap`, `/consistency`, and `/correct` expose pregame views.
`/save` and `/checkpoint` require confirmation and atomically store memory
with the snapshot. Restore requires confirmation; existing legacy snapshots
without memory are reconstructed as drafts. `/export` requires choosing public
or full draft JSON; public output excludes hidden records, NPC private knowledge,
internal metadata and nested backups. Full output may contain spoilers.
The draft export is not an active-story WORLD_MEMORY.json.
Deleting consent removes the active player row including its snapshots.
A conservative 1.2 MB serialized row limit rejects writes without mutating state;
five snapshot and five migration-backup limits remain. No automatic pruning of
memory records. A future active-story coordinator must persist recordTurn output
and complete checkpoints atomically; currently it is only exercised in tests.
No story generation, time progression or NPC simulation is enabled.

### Pregame compatibility and character worksheet
The existing eight-section profile accepts optional labeled lines for world
energy/laws, abilities, origin, limitations, equipment, inventory and attributes.
`/status`, `/skills`, `/inventory`, `/equipment`, `/time`, `/location`,
`/pause`, `/skip`, and `/compatibility` now have pregame responses.
The local checklist blocks explicit post-arrival inter-world travel and invalid
required fields; unmatched energy systems and incomplete laws are unresolved,
not automatically compatible. No character properties or equipment are invented.
An optional Workers AI advisory sends only world and ability sections after
a separate confirmation; its output is restricted to six predefined clarification
categories. It cannot authorize a character, change rules, create a scene or
confirm canon. A result is linked to the exact reviewed input and invalidated
on edit. Repeat AI checks are rate-limited to once per minute per player.
The profile remains a draft even after confirmation. There is deliberately
no production gameplay activation, NPC simulation or time progression.

### Isolated turn coordinator and diagnostics
The internal `simulation.js` implements a bounded, structured turn prototype:
explicit waits, observation, movement along known routes, literal player
dialogue, independent scheduled world/NPC events, explicit decision stops,
separate NPC knowledge, directional NPC relationships and memory updates.
It rejects inactive stories, invalid routes, inconsistent clocks, unresolved
memory contradictions and ambiguous input. Menus never advance time. Events
carry their own simulated times; interrupted moves are not silently completed.
NPC psychological dynamics are a small deterministic baseline, not a full
general-purpose narrative simulation. Only a validated candidate action may be
selected by Workers AI; invalid/unavailable model responses use a deterministic
fallback. No free-form model output modifies game state.

The production `/admin` menu exposes “Проверка игрового движка” and an optional
Workers AI check. Both use a fixed synthetic fixture, never player story state.
Only the latter writes a rate-limit timestamp/update metadata; neither saves
fictional test events. The turn coordinator is NOT wired to production player
actions or activation. Checkpoint requirements are returned as requests, not
marked complete; a future transaction must persist the full portable snapshot
before marking completion. No background narrative clock, story generation,
combat, or activation is enabled by this adapter update.

Workers AI requests for the NPC selector and preflight advisory use
the model's JSON Schema response format. Both object and JSON text
responses are accepted only after local allowlist validation. Diagnostics
distinguish missing bindings, quota/access reports, provider errors, empty,
malformed and disallowed responses without displaying raw provider details.
The synthetic check still never writes story state or player facts.

Narrative prototype: the diagnostic menu now exposes an isolated two-scene
test. The coordinator first commits only a permitted reaction and audited
utterance to synthetic memory, then the renderer derives the scene from new
public records and stops at an explicit decision. The model selects candidate
IDs from a bounded Russian dialogue catalog; it does not write arbitrary prose
or alter canon, player agency, or state. No production story is activated and
the synthetic fixture is never persisted. Only diagnostic rate-limit/delivery
metadata is saved. Free-form world generation, arbitrary player action
interpretation, broader dialogue, and live narrative persistence remain future
work.

Dynamic narrative prototype: a conservative whole-input parser supports
Russian observation, numeric waits, named reachable destinations, quoted
speech to a present named NPC, and exact pending decision labels. Unsupported
or ambiguous input requests clarification without advancing time. The
production diagnostic uses fixed synthetic inputs only. Up to two bounded
Workers AI calls create and review a literary draft from fresh visible facts;
local schema/reference validation and model review are not a guarantee of
semantic correctness. The draft is explicitly non-canonical, never persisted
or used to modify simulation state. The factual renderer remains authoritative.
No arbitrary player input is sent to AI or routed to live simulation.

Living-world prototype: daily deterministic schedules materialize on explicit
simulated turns only. NPCs depart and arrive via known routes, cannot talk while
in transit, pursue location-bound goals and form directional relationships only
when meeting conditions and earlier dependencies are satisfied. Events apply
once, carry per-event timestamps, and become public only at the stationary
player location; observers receive only their own event references. A pending
decision stops the schedule as well as the player clock. The fixed diagnostics
never write player rows or call AI. This is a small authored-schedule model,
not a complete autonomous city/world or unbounded schedule engine; past events
are retained with a 2048-event cap until a checkpoint/compaction design exists.

NPC psychology prototype: optional per-NPC private fatigue, social need,
stress and three character traits drive ranked authored work/rest/social
goals and permitted dialogue reactions. Time passes only on explicit
simulation intervals; an authored activity opportunity can select an
available alternative without inventing a new location or action.
An actual meeting relieves social need; directional relationship changes
adjust caution and stress using the applied (clamped) delta. Other NPCs do
not inherit that relationship change. No numerical psychological scores
or private goal IDs appear in public views. The AI selector receives the
permitted choices at the actual simulated interaction time, not stale
pre-turn choices. The fixed diagnostic requires no AI and never writes
player state. This is a bounded numerical prototype, not a full model of
personality, biographical memories, open-ended planning or romantic
dynamics. Live story activation remains disconnected.

Social evolution prototype: optional per-NPC adult romance preferences,
directional friendship, attraction, grievances and emotional aftermath.
Authored meetings require actual co-location. Cooperation builds trust
and closeness; conflict and betrayal have different directional effects.
Rivalry changes envy/jealousy toward the actual participant, not guessed
third-party information. An apology does not forgive a grievance; the hurt
participant may accept later, after sufficient repair and emotional recovery.
A romantic offer requires the initiator's willingness and independent
acceptance by an eligible adult NPC. Rejection closes that recipient's
boundary, ending a partnership closes both; only an explicit later
opportunity initiated by the respective NPC can reopen its boundary.
Relationship changes request checkpoints for significant events; the
prototype never marks them complete. Private scores, preferences and
unobserved events stay out of public memory and scenes. Emotional intensity
decays only during explicit game time. The fixed test uses artificial
adult NPCs only, no AI or player writes. This remains a bounded event-driven
prototype, not open-ended relationship planning, real psychology,
player romance, or a complete social simulation.

Combat prototype: optional isolated abstract one-on-one encounters with
explicit strike/guard/dodge/energy/hold/retreat/surrender choices. Fixed
fictional power, reaction and durability are not scaled to the opponent;
the deterministic opponent chooses from its own available actions without
seeing the player's chosen move. Condition, stamina, strain and energy
are separate bounded game values. An energy technique requires an authored
ability, matching world energy system, power ceiling and available resource.
Rounds resolve simultaneously, stop before any scheduled decision, and
interrupt if the opponent is no longer present. Defeat prevents subsequent
independent action; no automatic revival. Voluntary disengagement does
not teleport the character. A safe-location rest or limited fictional
recovery resource can restore game values after combat; interrupted resource
use consumes nothing, partial rest accounts only for elapsed minutes.
Significant outcomes request checkpoints, not fabricated saved snapshots.
Public observations omit opponent numeric attributes and ability data.
No actual physiology/medical model, weapons or body-target mechanics,
open-ended combat planning, multi-opponent combat, or production story
activation is implemented. The diagnostic uses a fixed artificial fixture
with no player writes or AI calls.

### Isolated development prototype
The coordinator supports an optional authored player progression state, without activating any actual story. Practice consumes game minutes and stamina, advances bounded practice counters and derives attributes under individual caps. Authored techniques require compatible world energy, prerequisites, location, lineage and (where specified) an available mentor; hidden awakening names are omitted from public views before discovery. Learning and selecting a technique are separate explicit actions. One permanent evolution and one temporary form are supported, with capped bonuses and explicit resource costs; overload or incapacitation ends the form. Reverting does not replenish resources. Sessions interrupted by a decision or mentor departure have no advancement or session resource charge; elapsed world time is retained. No XP, automatic assignment, cross-world conversion, or opponent scaling. These are fixed instructional rules, not a universal skill generator, NPC autonomous training, or live story integration. Telegram diagnostic: /admin → Проверка игрового движка → Проверить развитие персонажа. No AI calls or persistence in the diagnostic.

### Isolated autonomous research prototype
Optional authored research rules define a single compatible fictional energy system, known components, research locations, fixed session durations, control thresholds and costs. NPCs with authored research goals, individual talent and potential choose a project during scheduled opportunities, using their current psychological priorities. A research session must finish at its scheduled location; departure, other activity or actual meeting cancels it, and player decisions stop the simulation clock without finishing it prematurely. Training or research failures improve bounded control through practice; success can combine two distinct known original techniques in the same system under world and NPC limits. No recursive combinations or duplicate pair grants. Offscreen work is private to the researcher; visible events are added to memory. A synthetic combat opponent can adopt a stronger known technique only out of combat. For the player, explicit "создаю технику X + Y" uses already known compatible original techniques, a research location, sufficient control, time and resources; failure spends the session resources but grants no technique. Created techniques still require explicit selection. Generation is deterministic composition, not unrestricted AI creation, and no production story is activated. The NPC model does not yet simulate autonomous forms or transfer research results between arbitrary characters. Diagnostic: /admin → Проверка игрового движка → Проверить исследования и развитие NPC.

### Isolated finite economy prototype
Optional authored economy state contains a fictional currency, bounded accounts and capacity, finite resource nodes, commodity stock, item recipes, jobs, merchants and owned properties. Transactions are atomic, money is transferred between existing accounts (never minted), and trading prices depend on inventory with a bid/ask spread. Player transactions require explicit actions, local availability, adequate funds and capacity; changed prices or interrupted work cause no transaction. Crafting consumes inputs and time, tools wear, durable items have one instance per type per account, equipment slots require ownership, and broken equipment must be repaired with an authored recipe. An abstract combat round wears equipped weapon/armor without changing combat stats. Fixed property ownership determines access to facilities and resources. NPCs perform paired scheduled economic opportunities by current goal, with finite resources and the same transactional checks; hidden offscreen activities appear only in the involved NPC knowledge. No background ticks, live story activation, automatic resource respawn, property transfers, durable-item resale, complex currency markets or macroeconomic modeling. Diagnostic: /admin → Проверка игрового движка → Проверить экономику и инвентарь.

### Isolated political simulation
Optional authored faction state defines public or secret states, guilds and clans, NPC membership, leaders, goals, bilateral trust, treaties, embargoes, finite abstract civic supplies and territorial entry rules. Scheduled councils consume supplies; a defensive faction suffering a shortage can tighten entry requirements. Local talks require both delegates and compute a mutual outcome from goals and directional trust. Embargoes restrict transactions between affiliated actors. Scheduled deliveries transfer existing supplies only if a treaty permits and the source has a surplus; these are not linked to individual currency balances. A player may explicitly request membership, leave or petition for a permit; verified completed work can add bounded reputation. Border rules are rechecked at arrival. Published news travels via authored delivery slots and is visible locally; offscreen secret facts remain in participant memory, and public bulletins discovered on arrival become memory once. No background simulation, real-world politics, warfare mechanics, criminal justice, territorial conquest, dynamic elections, or production story activation. Fixed authored faction/territory population, simplified laws and diplomacy. Diagnostic: /admin → Проверка игрового движка → Проверить политику и фракции.

### Geography, travel and nature diagnostic

Optional synthetic geography: authored regions, terrain and settlement types, explicit route discovery, distances, authored transport modes/durations, deterministic per-region seasonal weather and calendar/daylight. Weather can slow/block travel, interrupt walking routes (NPC schedules retain authored durations), and constrain renewable outdoor resource gathering; no automatic relocation or changes without a player action. Daily ecological cycles update bounded fictional flora/fauna populations and regenerate only designated economy nodes. Hidden species and remote events are not exposed in the player view; no live-world data, random climate forecast, full food-web model, real-world physiology or background clock. The Telegram diagnostic uses a disposable fixture and no AI; production storytelling remains disabled.

### Isolated dynamic storylines prototype

Optional authored story opportunities have a deterministic seed, explicit opening/deadline/consequence times, timeline eligibility, probability, and gates on actual resource stocks, local weather, trust, faction treaties and earlier resolved outcomes. Players encounter only local public opportunities; acceptance, rejection and abandonment require explicit input. Observing, arriving and completing an existing economic job can fulfill matching accepted tasks only after a successful coordinator action, before the deadline; the memory record references the actual action. No automatic task acceptance, invented rewards, repeated completion or forced plot. At expiry the named NPC may independently resolve the opportunity according to location and current goals or the opportunity is missed. A completed task may have a single bounded delayed trust consequence; authored follow-up opportunities branch on finalized outcomes. The journal exposes last known statuses, not hidden or undiscovered opportunities. No external canon retrieval, arbitrary quest generation, full causal planning, global random event engine, real player story activation or live persistence. Diagnostic: /admin → Проверка игрового движка → Проверить события и сюжетные линии; disposable synthetic state only.

### Original world generation and adaptation

A deterministic schema-1 world template generator accepts a 32-bit seed, one of three genres (fantasy, science fiction, contemporary), early/late era and original primary/alternate timeline. The template supplies local geography, peoples, cultures, named historical facts, technology/item availability, fictional energy rules and limits, and an adapter to the existing simulation systems. The adapter constructs disposable synthetic fixtures only: no real player is spawned, no abilities or possessions are granted, and no state is persisted. Structural preflight checks an exact original-world ID, lineage, energy, requested abilities and equipment; matching declarations still need separate confirmation of provenance and acquisition. History assertions can be checked against the exact original package; external settings and unrestricted free text are not verified canon. World definition and selected static rules are rechecked during simulation. The Telegram catalog permits read-only previews of genre, seed, era and timeline; players can manually enter the displayed world ID in their draft. No automated external canon retrieval, unlimited procedural content, real physics, cross-world travel or production story activation. Diagnostic: /admin → Проверка игрового движка → Проверить генерацию миров.

### Integrated disposable simulation diagnostic

The coordinator, original-world adapter, free-input parser and factual scene renderer are exercised together in a 25-turn artificial fantasy-world sequence: voluntary quest, work/reputation, diplomacy, NPC research and relationships, study, technique selection, form/reversion, conversation, discovery, material gathering and crafting. An independently authored test decision interrupts time and an abstract combat fixture verifies a learned energy technique and recovery. Three generated genres are each advanced three simulated days, both in daily and six-hour increments; world state and event identities are compared independently of array ordering and turn-specific memory IDs. A disposable revision envelope rejects duplicate/stale actions, and an in-memory JSON snapshot is hashed, restored, validated, and replayed; corrupted bytes are rejected. These envelopes are not a production transactional or persistent save format. Archive records, causal references, checkpoint requests, public/private views and inactive real player state are checked. No network, live AI or real player writes in this diagnostic. It does not establish long-run scalability, actual D1 crash recovery, complete real gameplay or external canon compatibility. Diagnostic: /admin → Проверка игрового движка → Комплексная проверка.

### Server-save prototype and D1 diagnostic

The new server-save adapter is deliberately restricted to generated synthetic sessions and a separate `mlw_save_diagnostics_v1` table. It writes the current snapshot, preceding snapshot, SHA-256 checksums bound to the diagnostic session, revision and monotonically increasing request receipt in a single conditional SQL update. Snapshots are capped at 700,000 encoded bytes each; validation checks simulation, clock, memory and references before use. Duplicate latest requests return the stored response; older or stale revisions are rejected. Checkpoint metadata is only marked complete inside the full atomically persisted state. Explicit recovery copies a validated prior state into a newer revision while keeping the request high-water mark; invalid snapshots or backups fail closed. SHA-256 detects accidental corruption, not malicious database modifications by a privileged operator. Only the preceding snapshot is retained, not an off-site disaster backup.

The local suite simulates failures before and after SQL commit; the Telegram diagnostic uses actual D1 binding with random synthetic IDs, verifies concurrent writes, rereads, corruption rejection, recovery and cleanup, and never touches player rows. Temporary test rows are deleted in finally; if a Worker is terminated before cleanup, the next diagnostic removes test rows older than 24 hours. No live player story creation, live routing, real-player migration, or guaranteed recovery from provider-wide data loss. The existing player draft save system is unchanged. Diagnostic: /admin → Проверка игрового движка → Проверить серверные сохранения.

### Интерактивный игровой полигон (Telegram)

`/sandbox` (или «Администратор мультивселенной → Игровой полигон») показывает
отдельный учебный мир; создание требует подтверждения. Это не запуск личной
истории, и `/continue` по-прежнему не запускает её.

- `/test осматриваюсь`, `/test жду 5 минут`, `/test исследую окрестности`;
  другие действия — по поддерживаемой грамматике свободного ввода.
- По умолчанию /test строит сцены только из наблюдаемых фактов симуляции, без вызова Workers AI.
- Подтверждённый ход и текст ответа сохраняются вместе, с предыдущим снимком,
  ревизией и номером доставки Telegram; повтор последнего сообщения не
  выполняет второй ход. Меню, уточнение и просмотр не продвигают время.
- `/sandbox` показывает состояние, а «Последняя сцена» открывает сохранённый текст отдельно; откат
  и удаление учебного мира требуют отдельного подтверждения.
- Таблица `mlw_sandbox_v1` не содержит реальную анкету, настройки или память.
  Идентификатор записи привязан к текущей сессии согласия. Удаление
  полигона очищает оба снимка, оставляя только технический номер доставки
  для защиты от старых сообщений. `/delete_data` удаляет и эту отметку
  вместе с данными игрока атомарным D1 batch.
- Не вводить личные сведения в учебном мире. Один предыдущий снимок.
  До 700 000 байт старый формат остаётся без изменений; больше — неизменяемые
  UTF-8 части по 256 000 байт, с проверкой полной SHA-256 и атомарным D1 batch.
  Таблицы `mlw_sandbox_parts_v1` и `mlw_save_diagnostic_parts_v1` создаются
  автоматически. Существующий снимок переносится при следующем подтверждённом
  ходе без изменения канонических событий, ссылок, NPC-памяти или анкет.
  Удаление и откат освобождают только части, не связанные с текущим/предыдущим
  снимком; удаление данных включает все части соответствующего теста.
  Когда архив достигает 4 МиБ, он переносится в независимую цепочку страниц
  (таблицы `mlw_sandbox_archive_v1` и `mlw_save_diagnostic_archive_v1`).
  Рабочий снимок хранит проверяемый корень цепочки; новые группы дописываются
  без перезаписи прежних страниц. Хеш включает тестовый ID, ссылку на предыдущую
  страницу, признак начала сегмента и точные UTF-8 данные. Запись корня и
  новых страниц происходит атомарно. Откат восстанавливает предыдущий корень;
  отменённая ветка не участвует в игре, но страницы остаются до явного удаления
  полигона. Проверенный старый снимок переносится при следующем успешном ходе.
  Рабочий защитный предел около 8 МиБ (4 КиБ для восстановления) остаётся
  для неархивированных данных; добавление за одну транзакцию до 40 страниц.
  При отказе старые события не сокращаются. Суммарный архив больше не ограничен
  8 МиБ; полный аудит собирает весь архив (порциями по 8 страниц), поэтому
  память, CPU, квоты D1 и число запросов всё ещё ограничивают реальную
  длительность игры. Локально проверен архив более 9 миллионов байт.
  Новые сегменты получают отдельную неизменяемую цепочку каталога (в тех же
  таблицах, с признаками страниц 2/3); атомарное сохранение фиксирует оба
  корня. Каталог содержит ID, версию, видимость, точный UTF-8 диапазон записи
  и хеши страниц тела. Он не дублирует текст записей. Изолированный API
  `selectMemory` диагностического хранилища проверяет корень, каталог и
  хеши только затребованных страниц; поддерживает до 16 запросов ID/версий,
  выбирает актуальную версию при отсутствии версии в запросе, учитывает
  открытость и известные конкретному NPC ID. Возвращаемые ссылки ограничены
  фактически выбранными открытыми записями. Проверка выборки не заменяет
  полный аудит архива: повреждение незапрошенного тела обнаруживается полным
  чтением. Старый неиндексированный префикс при выборке читается полностью;
  новые записи индексируются без перезаписи старых. Каталог пока просматривается
  целиком (порциями), поэтому его IO растёт с историей. Бюджет 40 страниц на
  транзакцию теперь включает страницы данных и каталога; при превышении
  запись отклоняется без усечения.
  Игровые ходы учебного полигона (включая ИИ) используют проверенный каталог
  ID/версий и тела записей, известных NPC, плюс записи предыдущего хода.
  Новый ход дописывает группы, не изменяя архивный префикс. При старом индексе,
  повреждённом каталоге или слишком плотной выборке используется полное чтение.
  Личная история не подключена. Полный аудит выявляет повреждение пропущенных
  страниц. Индекс восстанавливается вместе с корнем при откате.
  Последний успешный тестовый снимок, его части и страницы архива копируются
  в отдельные таблицы той же D1 атомарно с игровым ходом. После начального
  копирования добавляются только новые архивные страницы. При повреждении
  рабочего снимка или архива полное восстановление проверяет копию и требует
  подтверждения; оно создаёт новую ревизию без повторного применения хода.
  Копии не защищают от утраты всей D1, и не являются независимым внешним
  резервным хранилищем. Удаление полигона удаляет обе копии.
  В Telegram: /admin → Проверка игрового движка → Проверить аварийное восстановление
  (одноразовый тест; не меняет существующий полигон).
  В Telegram: /admin → Проверка игрового движка → Проверить выборочную память
  (одноразовые искусственные записи, без доступа к существующему полигону).
  В Telegram: /admin → Проверка игрового движка → Проверить независимый архив
  (одноразовый тест с уменьшенным порогом; не изменяет игровой полигон).
  Для ИИ-диалога третье из трёх прошлых обращений может быть более давним
  совпадением по категории текущего намерения; только открытые записи,
  известные этому NPC, без исходных слов игрока.
- Локальные тесты эмулируют D1 через SQLite и Telegram через тестовый
  транспорт. После развертывания требуется проверка именно в Cloudflare.

### ИИ-повествование на учебном полигоне

- `/test_ai осматриваюсь` или `/test_ai говорю ИМЯ: «Здравствуй!»`
  — явное разрешение Workers AI на конкретный искусственный ход.
  Модель выбирает только допустимые идентификаторы реакции NPC, реплики и
  эквивалентные авторские формулировки наблюдаемых событий. Исходные слова
  игрока не отправляются модели; используется простая категория обращения.
- `/test_prose осматриваюсь` дополнительно запрашивает литературный черновик
  по открытым фактам с проверкой второй модельной операцией. Черновик явно
  отмечен как неканонический, хранится только в тексте ответа и не становится
  фактом мира или записью памяти NPC. Модельная проверка вероятностная,
  не является гарантией отсутствия выдумок.
- Допустимость реакции, порядок фактов, выбор формулировок, время и изменение
  состояния проверяются кодом движка. Недоступность AI, неправильный JSON или
  недопустимый вариант приводят к обычному повествованию по фактам.
  Повторная доставка возвращает сохранённую сцену, не выполняя ход повторно.
- Анкета, личная история и закрытые знания не передаются в эту подсистему.
  Поддерживаются ограниченные варианты реплик и формулировок, а не произвольные
  канонические диалоги. Реальная история по-прежнему заблокирована.
- Локальный тест использует имитацию Workers AI, SQLite и Telegram;
  рабочий Cloudflare требует отдельной проверки искусственного полигона.

### Качество литературных сцен и диалогов

Дополнительная локальная проверка отклоняет обрывки, заголовки локации и
времени, незавершённые предложения, повторяющиеся фразы и управляющие
символы до модельной проверки согласованности. При неправильном JSON,
неполном черновике или отрицательной проверке допускается одна повторная
попытка; при квоте, недоступной привязке или ошибке сервиса повторного
запроса нет. После отказа сохраняются только подтверждённые события.
Литературный черновик помещается перед вопросом игроку и не меняет канон.

Расширены авторские реплики с учётом категории обращения (приветствие,
вопрос, просьба, благодарность, прощание), допустимой реакции NPC и
последней видимой реплики того же NPC. Для погоды и местности добавлены
эквивалентные естественные формулировки. Категория обращения определяется
локально; приватная анкета, скрытые знания и дословное обращение игрока
не отправляются модели. Контекст остаётся ограниченным: языковая
проверка эвристическая, модельный контроль не доказывает истинность текста,
а канонический диалог по-прежнему состоит из авторских вариантов.

### Надёжный литературный режим с резервным описанием

Литературный запрос теперь использует обычную текстовую генерацию Workers AI
(без JSON schema), а отдельный проверяющий запрос — JSON с булевым решением.
Ссылки на исходные наблюдаемые факты прикрепляются кодом, а не генерируются
моделью. В контекст передаётся общая публичная проекция событий без исходных
слов игрока, закрытых знаний, анкеты и обычных отметок времени. После двух
неудачных попыток или одной ошибки доступа/квоты/сервиса модель не вызывается
повторно. Обрезанный ответ, отсутствие новых фактов и неверный результат
проверки различаются в диагностике. Непринятый текст не попадает в ответ
или сохранение. При отказе /test_prose показывает естественные авторские
формулировки погоды, местности и реплик, а неизвестные форматы записи —
дословно; все исходные факты сохраняются. Отдельный выбор вариантов фраз
Workers AI в литературном режиме больше не нужен. Литературный черновик
всегда неканонический. Самостоятельной проверки настоящего Workers AI
в локальной среде нет: тесты используют имитацию ответа провайдера.


### Контекстное литературное повествование и индивидуальная речь

Разрешённые канонические реплики ранжируются по характеру NPC (сдержанный,
открытый, нейтральный) и категории обращения. Для адресата восстанавливаются
до трёх последних подтверждённых обменов из открытой памяти и архива, только
если обе записи входят в его собственные знания и связаны ссылкой. В модель
передаются категории обращений и только прошлые реплики из авторского
каталога, а не исходный текст игрока. Повторное приветствие, продолжение
вопроса или просьбы могут получить соответствующие варианты; невозможные
реакции не разблокируются. Недавние реплики исключаются, пока существуют
другие варианты. При недоступности модели используется ранжированный
авторский вариант разрешённой реакции. Память не является полноценным
семантическим пониманием содержания разговора.

Литературный режим получает открытые местные условия (светлое/тёмное время
суток и температура), длительность хода, факт смены места и категории
записей прошлого хода. Прошлый контекст не является новым событием.
Атмосферные условия добавляются в фактическую сцену и сохраняются при отказе
модели. Подробность черновика ограничена объёмом подтверждённых событий.
Прямая речь в кавычках допускается только в точном совпадении с текущими
каноническими репликами. Остальные потенциальные противоречия проверяет
модель (вероятностная проверка); свободно сочинённый черновик остаётся
неканоническим. Новая схема данных и миграция не нужны: восстановление
контекста работает по уже имеющимся записям учебного полигона.

Для проверки после развёртывания: /test_prose осматриваюсь, затем
/test_prose говорю ИМЯ: «Привет!», повторное обращение или вопрос к тому же
NPC (если он присутствует). Лишь искусственный полигон; личная история
не запускается. Локальные тесты используют имитацию провайдера, поэтому
реальное качество литературной модели требует проверки в Telegram.

### Сенсорное восприятие и невербальное поведение (учебный полигон)

Модуль `perception.js` вводит ограниченные детерминированные правила
восприятия для искусственных миров. По завершённому осмотру или прибытию
в открытой памяти сохраняется отдельная запись со ссылкой на событие:
видимость при дневном свете, ночью и в непогоду; звуки дождя, бури и
воды у берега; запах влажной земли в дождливой лесной долине; видимые
местные растения и при достаточном показателе реакции — дополнительные
детали наблюдаемой фауны. Порог реакции 34 — условный игровой параметр:
учитывается развившийся показатель, включая уже приобретённую и активную
форму; усталость и ослабление ограничивают детальность. Никакие новые
сверхъестественные органы чувств или способности не назначаются.
Скрытые виды, удалённые места и невидимые подробности исключены.

При состоявшемся разговоре из выбранной допустимой реакции NPC и его
темперамента выводятся авторские наблюдаемые жесты и интонации. Жесты
не показываются при недостаточной видимости, интонация возникает только
при произнесённой реплике; скрытые эмоции, мысли и намерения не раскрываются.
Запись ссылается на фактическую реплику NPC и не прибавляет игровое время.
Меню, прерванные осмотры и личная история не создают таких записей.
Существующие снимки сохраняют совместимость, поскольку новых обязательных
полей состояния нет. Действия остаются доступны через /test без AI.

В /test_prose модель получает только открытые записи восприятия вместе
с остальными фактами. Запрос ориентирован на литературный переход и
сенсорную картину, а не повторение технической строки об осмотре.
Проверка вероятностная, поэтому свободный черновик сохранён отдельно
от канона; при отказе выводятся все авторские наблюдения.
Проверки через настоящий Workers AI и визуальная оценка текста нужны
после развёртывания. Модель ограничена указанными авторскими правилами,
не моделирует полную физику ощущений или все возможные жесты.

### Чистовой режим игрового повествования (только искусственный полигон)

- `/test_story осматриваюсь` — единая сцена без отдельного литературного
  черновика, технической статистики ИИ и сообщений о причинах отклонения.
  Явное разрешение на Workers AI распространяется только на этот ход,
  с теми же ограничениями передачи данных, что в /test_ai.
- `/test_story говорю ИМЯ: «Привет!»` — подтверждённая реакция NPC,
  связанный с ней наблюдаемый жест или интонация и дословная реплика
  объединяются в один фрагмент.
- `/test_prose` — прежний диагностический режим: показывает фактическую
  сцену, неканонический черновик и результат проверки.
- `/sandbox` — состояние теста, ревизия, инвентарь и восстановление; отдельные
  кнопки открывают последнюю сцену и справку. Просмотр не меняет время.
- `/test` остаётся режимом без ИИ.

Чистовой режим не заменяет реальные события свободным текстом модели.
Worker получает только допустимые варианты формулировок и выбирает
их по индексам. Неизвестные формы записи остаются дословными; сцена
формируется однократно в хронологическом порядке. Объединяются соседние
наблюдения окружения и связанная реплика с невербальным поведением.
Повторный технический комментарий о темноте убирается, если темнота
уже описана в наблюдении; два самостоятельных одинаковых события не
сливаются. Реплики и варианты выбора сохраняют буквальный смысл.
При ошибке модели сцена собирается из авторских вариантов без скрытого
повторного хода. Повествование выводится только после фиксации снимка,
повторная доставка возвращает ранее записанный ответ.

Это ограниченный безопасный чистовой режим: пока не используется свободная
литературная генерация как единственный источник сцены. При длинной сцене
действует прежний лимит ответа Telegram, а подтверждённые факты остаются
в памяти учебного состояния. Проверки проводятся на искусственном
полигоне, реальный игровой процесс не подключён.

### Свободный ввод обычным текстом (учебный персонаж)

В главном меню открой /sandbox, создай учебный мир при необходимости
и выбери «Свободное управление текстом». Пока режим включён, можно
отправлять обычные сообщения без /test: «осматриваю окрестности»,
«подожду пять минут», «говорю ИМЯ: Привет, как дела?». Точные действия
прежнего парсера также доступны. При ожидающем выборе можно ответить
названием варианта или его порядковым номером. Запросы «где я?»,
«инвентарь», «куда могу пойти?», «что продают?», «мои техники» и
«мои задания» показывают только открытые данные, не продвигая время.

Намерения разбираются локально по ограниченному набору русских выражений,
без отправки пользовательского текста или состояния в Workers AI.
Неизвестное намерение, отсутствующий собеседник, условное или составное
действие требуют уточнения. Обычный союз «и» не считается явной последовательностью; при включённом
свободном вводе можно разделить до трёх шагов словами «затем», «потом»
или точкой с запятой. Каждый следующий шаг зависит от результата предыдущего. Чистовая сцена
собирается из подтверждённых фактов и авторских вариантов; /test_story
остаётся явным отдельным разрешением на обработку фактов в Workers AI.

Режим хранится в отдельной таблице D1 mlw_sandbox_text_v1, не в анкете
или снимке. /menu, переход к анкете и другие обычные разделы выключают
режим; отдельная кнопка позволяет выключить его без перехода. Устаревшая
доставка не включает его повторно после более нового выхода; фиксация
обычного хода проверяет, что идентификатор режима не изменился.
Откат и удаление учебного прогресса выключают режим, /delete_data
удаляет также его техническую запись. Новая схема создаётся автоматически.
Личная история не подключается и не запускается.

### Свободный ввод с ИИ и последовательные действия

В /sandbox после выхода из обычного режима выбери «Свободное управление
с ИИ» и отдельно подтверди обработку ограниченных данных Workers AI.
В обеих разновидностях свободного ввода доступны запросы без хода и
явные цепочки: «Сначала осматриваюсь, затем жду пять минут».
ИИ выбирает только разрешённые варианты реакций и формулировок;
исходный ввод, анкета и скрытая память не передаются. При отключении
режима новые вызовы модели блокируются, уже начатый вызов может завершиться,
однако устаревший снимок не записывается.

Цепочки содержат два-три явно разделённых шага наблюдения, ожидания,
исследования, перемещения или диалога (реплика в кавычках). Движок заново
распознаёт и проверяет очередной шаг по текущему искусственному состоянию.
Перед ожидающим решением, при недоступном действии, прерванном пути,
активном бою или после диалога цепочка останавливается. Остальные шаги
не сохраняются как отложенные намерения. Боевые, финансовые и другие
действия с последствиями остаются отдельными ходами.

Все обработанные шаги фиксируются одним условным обновлением D1 с общей
квитанцией доставки. Каждый шаг имеет отдельный игровой ход и память;
ревизия увеличивается один раз на запрос. Откат возвращает состояние
до всей предыдущей цепочки. При конфликте ревизии или режима запрос
не фиксируется. Сцены ограничены существующим лимитом Telegram.
Личная анкета, память и история остаются вне этого механизма.

### Единая сцена последовательных действий

В свободном вводе (с ИИ и без ИИ) выполненная цепочка отображается одной
сценой: общий интервал игрового времени, последовательные подтверждённые
события и один финальный вопрос. Неизменившиеся местные условия (температура,
освещение, погода и одинаковые сенсорные наблюдения) не повторяются внутри
цепочки; после смены места или условий описания обновляются. Повторный явный
осмотр остаётся действием, а независимые события с одинаковым текстом —
отдельными фактами. Реально прошедшее время ожидания показывается и при
возникновении событий. При остановке указывается, что остальные действия
не выполнены, и выводится исходный выбор движка.

ИИ выбирает только проверяемые варианты формулировок; объединение сцены
не вызывает дополнительный ИИ-запрос и не изменяет память, ход времени
или правила сохранения. Диагностические команды сохраняют прежний формат.

### Контекст повествования между ходами

В чистовом повествовании (/test_story и оба режима свободного ввода)
последовательность или одиночный ход сохраняют небольшой локальный контекст:
границы последнего описания (место, время, ход), ранее показанные условия
местности и восприятия, признак осмотра. Он отделён от канонической памяти
и включён в проверяемый снимок D1. Старые снимки без этого поля открываются
без миграции; новая сцена описывает окружение заново.

Следующие ходы показывают изменения температуры, освещения, погоды и
окружения; одинаковые условия не дублируются. Новое место описывается
заново, повторный явный осмотр остаётся действием, события и реплики
не скрываются даже при одинаковом тексте. Необязательные переходы
опираются только на фактический ход времени и подтверждённое прибытие.
Запросы состояния, меню и отклонённые действия контекст не меняют.
Откат восстанавливает контекст соответствующего снимка; повторная доставка
возвращает исходный ответ. Диагностический ход или сокращённая длинная
сцена сбрасывают контекст, чтобы не считать непоказанные сведения
описанными. Контекст не отправляется модели; реальные анкеты и истории
не задействованы. Это ограниченная память последнего места, не полный
архив художественного текста.

Повторный осмотр можно явно запросить фразами «Снова осматриваюсь»,
«Ещё раз осматриваюсь», «Вновь оглядываюсь» или «Осматриваюсь снова».
Такие фразы означают один новый осмотр, а не автоматический повтор
предыдущего действия. Неопределённое «снова», условные намерения и
недоступные действия требуют уточнения; ожидающее решение и бой
нельзя обойти этой формулировкой.

### Эмоциональная память учебных NPC

Дополнение действует только в искусственном полигоне. В свободном вводе
можно обратиться к доступному NPC по имени:

- `Говорю ИМЯ: обещаю поговорить позже` и затем `Говорю ИМЯ: продолжим разговор`;
- `Говорю ИМЯ: не буду выполнять обещание` — явный отказ от ещё открытого обещания;
- `Говорю ИМЯ: ты мне доверяешь?`;
- `Говорю ИМЯ: прости за нарушенное обещание`;
- `Говорю ИМЯ: давай помиримся`.

Доверие, подозрительность, уважение, близость и привязанность — направленные
показатели отношения NPC к искусственному персонажу, не взаимные чувства.
Подтверждённое выполнение получает положительный бонус максимум один раз
за игровой день у конкретного NPC; остальные выполнения помнятся без бонуса.
Выполнения в разные дни могут постепенно укреплять привязанность при
достаточном доверии и отсутствии открытого конфликта. Явное нарушение
закрывает обещание и ухудшает отношения; простое истечение срока встречи
без достоверного свидетельства вины не даёт штрафа. Извинения не
равны прощению: нужны как минимум два разных игровых дня с подтверждённым
выполнением после извинения, восстановленное доверие и отдельный разговор.
NPC может отказаться от общения; романтические отношения не возникают
автоматически.

Приватная причинная память хранится в снимке вместе с игрой, включая архив,
и восстанавливается при откате. Сырые показатели и скрытые записи не
поступают в ИИ-повествование. Чистовая сцена убирает техническую строку
договорённости только если её содержание уже подтверждено в реплике;
каноническая запись остаётся доступна движку. Это ограниченная модель
эмоциональных последствий конкретных действий, не свободная симуляция
всех возможных человеческих чувств.

### Дружба, границы и романтические отношения учебного персонажа

В изолированном полигоне учебный персонаж по определению взрослый (25 лет);
это не возраст пользователя и не данные его анкеты. Старые учебные снимки
поддерживаются без изменения схемы. Взаимная дружба начинается отдельным
обращением «Говорю ИМЯ: давай дружить», когда есть подтверждённые поступки
минимум в два разных игровых дня, достаточное доверие и нет конфликта.
«Мы друзья?» и «Как наши отношения?» запрашивают известное отношение.

Романтическая совместимость пока задана для общительного Мастера учебного
мира; Посланник берега не обязан испытывать романтический интерес. Требуются
взрослые участники, взаимная дружба минимум сутки, пять разных дней с
подтверждёнными поступками, доверие, привязанность, отсутствие конфликта,
локальная доступность и отсутствие действующего романтического союза NPC
с другим NPC. «Давай встречаться» — явное предложение, а не автоматическое
начало отношений. NPC может независимо предложить отношения при обычном
ожидании/осмотре/прибытии, если условия позволяют, не более одного раза
до повторного явного разрешения. Предложение действует игровые сутки.
«Согласен на романтические отношения» или «Согласна на романтические
отношения» подтверждает ответ на действующее предложение; состояние
проверяется повторно. ИИ не выбирает согласие игрока.

«Не хочу романтических отношений», «Давай расстанемся» и «Не хочу дружить»
уважаются даже если местный NPC не отвечает. «Готов обсуждать отношения»
снимает только обозначенную игроком границу, не даёт согласия за NPC.
После существенной потери доверия при открытом конфликте NPC может сам
завершить романтические отношения при следующей доступной локальной
встрече; повторное начало после такого решения в этой модели не предусмотрено.
Чувства игрока не вычисляются. Причинные приватные записи о статусах и
предложениях сохраняются вместе с памятью и восстанавливаются из архива
и при откате; в повествовании остаются только наблюдаемые действия и реплики.

В учебной симуляции введено ограниченное ежедневное восстановление
усталости неподвижных NPC с 21:00 до 07:00 по игровым часам, без продвижения
времени на паузе. Это упрощённая модель, а не полноценное расписание сна.
Тесты используют искусственные миры и локальный обработчик Telegram с
D1-совместимой БД и имитацией ответов ИИ. Реальные истории, анкеты и
сохранения не изменяются.

### Индивидуальность и развитие личности учебных NPC

Только в искусственном полигоне при первом подтверждённом ходе создаётся
индивидуальный профиль NPC на основе его заданной профессии и целей:
мастер, исследователь, торговец или общий тип. Старые снимки читаются без
миграции; новые черты начинают развиваться после первого нового хода, без
ретроактивного начисления. Ценности и привычки заданы для этих типов,
а не придуманы на основании личной анкеты игрока.

В свободном вводе можно спросить доступного NPC: «Расскажи о себе»,
«Что для тебя важно?», «Какие у тебя привычки?», «Какая у тебя цель?»,
«Как ты изменился?». Ответ зависит от профессии, подтверждённого опыта
и готовности разговаривать. NPC не обязан отвечать при конфликте,
недоступности или усталости.

Реально выполненная профессиональная деятельность, исследовательский
прогресс, сотрудничество, выполненные и нарушенные обещания, примирение
дают максимум одно изменение каждой категории за игровой день для
конкретного NPC. Причинный след связывается с уже состоявшимся событием.
Практика повышает устойчивость профессиональной мотивации; положительный
опыт способствует открытости, негативный — осторожности. Эти ограниченные
показатели влияют на оценку приоритетов и реакции, не обходя ограничения
на усталость, доступность и согласие. После трёх и семи разных дней
практики меняется этап собственной долгосрочной цели. Уставший NPC
при доступной локальной возможности может самостоятельно выбрать уже
заданный отдых вместо работы; отдых не выдаёт профессиональный прогресс.

Приватные счётчики, ссылки на причины и профиль сохраняются в снимке
и проверяются при чтении; в ИИ передаются только категории обращений,
разрешённые формулировки и открытые подтверждённые реплики/события.
Тесты проверяют архивацию, откат, причинность и изоляцию реальной анкеты.
Это ограниченная модель четырёх заданных профилей и нескольких стадий
целей, а не произвольное создание биографий или всех жизненных ситуаций.

### Чистовая полировка сцен

В учебном чистовом режиме обычная интонация не повторяется как техническая
пометка, значимый жест и отличительная интонация сохраняются. В разговоре
приглашение к следующему действию учитывает реплику NPC; решения по-прежнему
показывают все варианты. Повторные вопросы о личности чередуют проверенные
равнозначные реплики по публичной памяти конкретного NPC, не меняя его факты.
Смена погоды при повторном осмотре не дублирует уже известный рельеф.
Справка и последняя сцена открываются отдельно, без игрового хода.

Проверка больших снимков: /admin → Проверка игрового движка → Проверить большие сохранения. Используются только отдельные временные искусственные записи, не текущий учебный мир; после проверки части и снимки удаляются.

### Внешнее резервное копирование (искусственная диагностика, R2)

Внешняя копия отделена от D1: один проверяемый объект в приватном R2,
с идентификатором искусственного сохранения, ревизией, номером последнего
запроса, полным логическим состоянием, архивом и ответом. SHA-256 проверяет
случайное повреждение (не защищает от администратора с правом записи).
Условная атомарная запись по ETag не позволяет старой ревизии заменить
новую; повтор той же ревизии не создаёт новую копию. При ошибке записи
последняя подтверждённая копия остаётся, следующий запуск повторяет попытку.
Операционный предел полного экспортируемого JSON — 16 МиБ; переполнение
отклоняется без обрезки. Это не инкрементальная R2-копия всего архива.

В конфигурации развёртывания включён только искусственный внешний режим:
`"r2_buckets": [{"binding":"BACKUP_BUCKET","bucket_name":"mlw-synthetic-backup"}]`
и `MLW_EXTERNAL_SYNTHETIC=enabled`. Оператор подтвердил создание приватного
bucket класса Standard. Для фактической активации требуется успешное
развёртывание Worker с этим binding и проверка через Telegram.
Не подключать публичный доступ. Отсутствие binding или выключенный флаг
не ломают обычного бота. Использование R2 подчиняется тарифам аккаунта.
Существующий 15-минутный cron обслуживает только один фиксированный
искусственный контрольный ID, создаёт один тестовый ход и повторяет
синхронизацию без новых ходов. Он не копирует текущий полигон, анкеты,
реальные истории, Telegram ID или сообщения. Копируется только принятый ход;
между сохранением и успешной внешней записью существует окно риска.
Отдельное включение пользовательских сохранений — будущий этап.

При потере всех строк контрольного ID внешняя копия не заменяется пустой.
Оператор проверяет приватный объект R2, выбирает точные revision/checksum
и после явного подтверждения передаёт переменную
`MLW_EXTERNAL_RESTORE_CONFIRM=<revision>:<checksum>` в Worker,
направленный на новую D1. После успешного восстановления убрать переменную.
Не перезаписывает существующую запись; не запускает историю. Этот протокол
не восстанавливает аккаунты или анкеты; для них нет разрешённого экспорта.
В Telegram: /admin → Проверка движка → Проверить внешнюю копию. При включённом
R2 тест временно удаляет только строки нового диагностического ID, проверяет
восстановление и удаляет временную копию. Локальный тест дополнительно
закрывает исходную SQLite и восстанавливает из имитации R2 в пустую БД.
Не удалять общую D1 для проведения проверки. R2 в том же аккаунте не защищает
от полной потери аккаунта или удаления самого bucket; нужна отдельная
копия/политика хранения для такого сценария.

### Мониторинг резервирования и отдельная D1 (искусственный контур)

Реальные события планировщика каждые 15 минут записывают только технический
итог синхронизации фиксированного искусственного ID в `mlw_external_health_v1`.
Повтор одного интервала учитывается один раз, попытки и ошибки сохраняются;
окно журналирования — до семи суток. Панель «Автоматические резервные копии»
ничего не запускает и не создаёт доказательства успешного cron вручную.
Панель показывает два независимых окна: последние 24 часа и историю
наблюдения до семи суток (от первой доступной записи). 24 часа без сбоев
подтверждаются только по 96 завершённым интервалам последних суток,
без пропусков, ошибок попыток и устаревшего последнего успеха.
Ошибки текущего незавершённого интервала также блокируют готовность.
Старые пропуски остаются видимыми в недельном отчёте, но не блокируют
новое чистое окно 24 часов. Для пропусков и ошибок показаны последние
пять отметок UTC; отсутствие строки не доказывает причину сбоя
(пропуск Cron, сбой Worker или невозможность записи журнала).

Планировщик выполняет одну повторную попытку каждой синтетической
синхронизации после короткой паузы, в том же интервале. Успешный повтор
не стирает зарегистрированную ошибку. Не создаются задним числом
пропущенные запуски, и требование явного подтверждения аварийного
восстановления не обходится. Недельный и суточный отчёты относятся
именно к контрольной копии R2, а не к общей доступности сервера.

Опционально задайте runtime secret/variable `MLW_BACKUP_ALERTS=enabled`
при уже настроенном `MLW_ADMIN_CHAT_ID`. Уведомления идут только
назначенному владельцу и только о синтетической синхронизации:
окончательный сбой R2 или независимого зеркала, ошибка попытки,
пропуск предыдущего интервала, недоступность журнала.
Отправляется не более одного сообщения на шестичасовое окно UTC,
с атомарной отметкой перед отправкой (без повторной спам-рассылки
при неоднозначном результате Telegram). По умолчанию отключено.
При полной остановке Worker или недоступности D1/Telegram собственные
оповещения не гарантируются; необходим внешний мониторинг.
Никакие личные истории не читаются и не запускаются этим мониторингом.

Для теста «Восстановление в отдельной D1» нужно создать новую пустую базу
`mlw-synthetic-recovery` в том же аккаунте Cloudflare и добавить отдельный
D1 binding `RECOVERY_DB` с её фактическим database_id в `wrangler.jsonc`.
Не менять binding `DB`. Без отдельной базы тест честно сообщает об отсутствии
подключения. Перед созданием данных проверяется схема целевой базы: допускается
только пустая база или ранее помеченный искусственный контур; наличие таблиц
первичной базы, неизвестных таблиц или несовпадение маркера блокирует тест.
Синтетический снимок сохраняется в R2, его временная запись исходной D1
удаляется, затем он восстанавливается в отдельной D1 с проверкой точной ревизии,
контрольной суммы и повторной доставки. Тест очищает только свой новый ID,
не удаляет базы и таблицы. Личная история и анкеты не экспортируются.

### Независимые ревизии внешней копии (искусственный контур)

Дополнительный адаптер записывает отдельный объект R2 на ревизию под
`mlw/diagnostic-versions-v1/<test-id>/rev-<revision>.json`. Условная запись
«только если объект отсутствует» не позволяет повторному вызову заменить
даже повреждённую ревизию. Проверяются идентификатор, номер ревизии,
контрольная сумма SHA-256 и содержимое. Для восстановления нужны явное
подтверждение, точная ревизия и её контрольная сумма; отсутствующая или
повреждённая ревизия не подменяется предыдущей автоматически. Целевой
снимок D1 должен отсутствовать. Внешняя копия сохраняет действующий предел
16 МиБ полезной нагрузки; превышение отклоняется без усечения.

В Telegram: «Проверить версии внешних копий». Тест создаёт новый
искусственный ID и три ревизии, повреждает только его временную основную
копию, удаляет его временные строки D1 и восстанавливает последнюю
ревизию из отдельного объекта. Завершение проверяет точное содержимое,
защиту от повторного хода и очистку временных записей.
Планировщик и его контрольная копия не изменены, поэтому суточное
наблюдение не прерывается самим тестом. Автоматическое версионирование,
каталог ревизий, срок хранения и защита от удаления всего R2 остаются
следующими этапами; личные сохранения не обрабатываются.

### Автоматическая серия ревизий и каталог (искусственный контур)

`MLW_EXTERNAL_VERSIONS=enabled` включает отдельного фиксированного
синтетического персонажа, не совпадающего с контрольным ID предыдущего
суточного наблюдения. Worker вызывает обе независимые задачи каждые
15 минут; старый мониторинг, его таблица и контрольная копия не меняются.
В новой серии только три ревизии (0, 1, 2). До следующего принятого хода
действующая ревизия должна быть проверена в R2. Дубликат интервала не
продвигает игровое время; после двух искусственных ходов серия прекращает
развитие, но продолжает проверять содержимое копий. После сбоя записи
принятый текущий снимок синхронизируется повторно, без повторного хода.
Ревизии не перезаписываются и не удаляются автоматически.
При отсутствии D1 и наличии объектов R2 новая история не создаётся.
Повреждение/пропажа предыдущей ревизии или конфликт с D1 останавливает
автоматическую серию; молчаливого отката нет.

«Каталог автоматических копий» читает список объектов только по префиксу
нового искусственного ID, обрабатывает страницы R2 и проверяет SHA-256
каждой из трёх ожидаемых ревизий. Отсутствующие и непроверяемые объекты
отмечаются отдельно. Панель не запускает синхронизацию, не создаёт
записи планировщика и не изменяет состояние. Полный независимый каталог
доступен даже при потере D1. Номер ревизии и сокращённый отпечаток
показываются без содержимого архива.
Это ограниченный контрольный контур, не универсальное резервирование
пользователей. Лимит 16 МиБ на снимок сохраняется. Защита от удаления
всего bucket/аккаунта и отдельная внешняя копия ещё не реализованы;
автоматическое удаление по сроку хранения намеренно не включено.

### Независимый резерв вне R2 (только искусственные записи)

`MLW_INDEPENDENT_MIRROR=enabled` добавляет автоматическое зеркалирование
трёх ревизий контрольного VERSION_CANARY_ID в уже отдельную RECOVERY_DB.
Снимки сохраняются в неизменяемых манифестах и частях до 512000 байт,
одним атомарным пакетом; проверяются SHA-256, размер и порядок частей.
Лимит конверта — 16 МиБ. Каждая плановая доставка копирует не более
одной недостающей ревизии; после заполнения выполняется циклическая сверка.
Отсутствие исходной D1 и R2 при наличии зеркала блокирует создание нового
VERSION_CANARY_ID. Обе фиксированные контрольные записи исключены из TTL.
Каталог доступен без R2. Восстановление из зеркала проводится в отдельной
D1 под новым временным искусственным ID, без исходных привязок, с точным
выбором ревизии и проверкой суммы; существующий снимок не заменяется.
Проверка не удаляет рабочую D1 или R2. Временный ID удаляется, зеркало
сохраняется. Не используется личная история или учебный прогресс.
Это третья копия в том же аккаунте Cloudflare, не защита от потери всего
аккаунта/провайдера; автоматические копии реальных пользователей выключены.

### Переносимый архив вне аккаунта Cloudflare (только искусственный персонаж)

Три проверенные неизменяемые ревизии контрольного персонажа выгружаются **только** из отдельной recovery D1. Ни рабочие сохранения, ни анкеты, ни токены не включаются. Настройте приватную переменную Worker `MLW_PORTABLE_EXPORT_CHAT_ID` с числовым ID собственного личного чата (не помещать в GitHub). При отсутствии переменной экспорт закрыт. В меню проверки движка выберите «Копия вне Cloudflare», затем подтвердите отправку искусственного архива. Скачайте JSON на независимое устройство; сохраните полный SHA-256 из подписи отдельно. Telegram — транспорт, не гарантия хранения. Автоматической внешней отправки и резервирования реальных игроков нет.

Сохраните также исходники соответствующей версии движка вне Cloudflare, включая каталог telegram и файлы релиза. На локальном компьютере с Node.js, поддерживающим `node:sqlite`, из каталога telegram:

```sh
node offline-recovery.mjs verify mlw-synthetic-portable-v1.json FILE_SHA256
node offline-recovery.mjs restore mlw-synthetic-portable-v1.json FILE_SHA256 2 REVISION_SHA256 recovered.sqlite --confirm
```

Замените FILE_SHA256 на сохранённую полную сумму файла и REVISION_SHA256 на полную сумму выбранной ревизии из вывода verify. Допустимы ревизии 0–2. Целевой файл обязан отсутствовать; при ошибке после создания не используйте частичный файл, выберите новую цель. Успех проверяется сравнением полного восстановленного состояния с архивом. Максимум переносимого файла — 16 МиБ; превышение отклоняется без усечения. Контрольная сумма обнаруживает изменения относительно отдельно сохранённой суммы, но не является цифровой подписью.

Эта процедура не требует Cloudflare, Telegram API, сетевого доступа или облачных токенов. Она восстанавливает тестовое игровое сохранение в локальной SQLite, **не весь аккаунт Cloudflare**. Для повторного развёртывания в другом аккаунте нужны новые ресурсы D1/R2, конфигурация, настройка допустимого hostname Worker, секреты и webhook Telegram; выполнять отдельно на тестовой инфраструктуре. Не удаляйте рабочий аккаунт для проверки. Не загружайте реальные данные в диагностический архив.

### Предрелизное разграничение технических полномочий

В Cloudflare Worker `multiverse-living-world` в разделе **Runtime variables and secrets / Production** настройте отдельный Secret `MLW_ADMIN_CHAT_ID`: положительный числовой Telegram ID владельца в виде строки. Не сохраняйте значение в GitHub. Без настройки или при неверном формате технические функции заблокированы у всех. `MLW_PORTABLE_EXPORT_CHAT_ID` остаётся отдельной проверкой получателя искусственных экспортов; одного разрешения на экспорт недостаточно для технического доступа.

Команда `/admin`, кнопка технического меню и все действия `diagnostics` / `diagnostics_*` проверяют отправителя каждого приватного обновления до чтения или записи данных и до вызова ИИ. У обычного игрока пункт игрового администратора ведёт только к справке/поддержке. Полигон `/sandbox` и `/test*` остаются отдельным личным учебным режимом с существующей изоляцией сохранений. Обычные игроки не получают доступа к общей диагностике, каталогам контрольных копий или административному восстановлению. Смена владельца сразу запрещает действия прежнего владельца на новом развёртывании, даже по старым кнопкам.
