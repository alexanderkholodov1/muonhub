/**
 * MunHub 5.0 — Data Manager
 * 
 * Owns ALL data state: sessions, realtime, processed arrays.
 * Handles Firebase subscriptions for the currently selected profile.
 * Provides the LTTB downsampling algorithm and a change-driven
 * notification so ChartManager only redraws when data actually changes.
 * 
 * v4.8 BANDWIDTH OPTIMIZATIONS:
 *   • Sessions: child_added/changed/removed instead of value listener
 *     (avoids re-downloading ALL sessions on every minute save)
 *   • Realtime: child_added instead of value listener
 *     (avoids re-downloading 500+ entries on every new event)
 *   • pushLocalRealtime: time-based cleanup (8 min) not count-based
 *   • cleanupAllRealtime removed — only current profile cleaned
 * 
 * Depends on: config.js, firebase-manager.js
 */

const DataManager = (() => {
    // ─── State ──────────────────────────────────────────────────────────
    let _currentProfile = '';
    let _sessionsData = {};
    let _allData = [];            // sorted minute-level points
    let _realtimeData = [];       // last N realtime entries
    let _latestData = null;
    let _hasRealtimeData = false; // true when profile has realtime entries
    let _lastRealtimeTs = 0;      // newest realtime timestamp (ms) of this profile
    let _realtimeLoaded = false;  // true once the initial realtime backlog has arrived
    let _subscribedDb = null;     // database instance the current listeners belong to

    // Firebase listener refs (so we can .off() cleanly)
    let _sessionRef = null;       // whole history, only once something needs it
    let _historyPromise = null;
    let _recentRefs = new Map();  // session id → query of its last minutes
    let _lastSessionCheck = 0;
    let _realtimeRef = null;
    let _latestRef = null;

    // Debounce rebuild (child_added fires many times on initial load)
    let _rebuildTimer = null;
    const _REBUILD_DEBOUNCE_MS = 150;

    // Change-notification callbacks
    /** @type {Function[]} */
    const _listeners = [];
    /** @type {Function[]} */
    const _realtimeListeners = [];

    // ─── Public Accessors ───────────────────────────────────────────────
    function getAllData()        { return _allData; }
    function getRealtimeData()   { return _realtimeData; }
    function getLatestData()     { return _latestData; }
    function getSessionsData()   { return _sessionsData; }
    function getCurrentProfile() { return _currentProfile; }
    function hasRealtimeData()   { return _hasRealtimeData; }
    /** False while the initial backlog is still arriving: too early to judge freshness. */
    function isRealtimeLoaded()  { return _realtimeLoaded; }

    /** Returns the timestamp (ms) of the most recent realtime entry, or 0 */
    function getLastRealtimeTimestamp() {
        // Not the last array element: entries can arrive out of order (e.g. the SDK
        // re-adds old ones when a read-only visitor's cleanup is denied).
        return _realtimeData.length ? _lastRealtimeTs : 0;
    }

    /** Returns true if realtime data exists but is older than PERF.REALTIME_RETENTION_MS */
    function isRealtimeExpired() {
        if (!_hasRealtimeData) return false;
        const lastTs = getLastRealtimeTimestamp();
        if (!lastTs) return false;
        return (Date.now() - lastTs) > PERF.REALTIME_RETENTION_MS;
    }

    // ─── Listener Registration ──────────────────────────────────────────
    function onChange(fn) {
        if (typeof fn === 'function') _listeners.push(fn);
    }
    function onRealtimeChange(fn) {
        if (typeof fn === 'function') _realtimeListeners.push(fn);
    }

    function _notify() {
        for (const fn of _listeners) {
            try { fn(); } catch (e) { console.error('[DataManager] listener error:', e); }
        }
    }
    function _notifyRealtime() {
        for (const fn of _realtimeListeners) {
            try { fn(); } catch (e) { console.error('[DataManager] realtime listener error:', e); }
        }
    }

    // ─── Profile Subscription ───────────────────────────────────────────
    /**
     * Subscribe to a profile's data in Firebase.
     * Uses efficient listeners to minimize bandwidth:
     *   • latest: .on('value') — tiny payload, always needed
     *   • sessions: the last minutes; the whole history only on demand
     *   • realtime: child_added — only new entries, not full re-download
     */
    function subscribeToProfile(profileId) {
        const db = FirebaseManager.getDb();
        if (!db || !profileId) return;

        // Already listening: resubscribing would download everything again.
        if (profileId === _currentProfile && db === _subscribedDb) return;

        // Unsub previous and drop its data, so two profiles never mix.
        disconnect();
        _currentProfile = profileId;
        _subscribedDb = db;

        const base = db.ref(`profiles/${profileId}`);

        // ── Latest value (for live stats) — tiny, always-on ──
        _latestRef = base.child('latest');
        _latestRef.on('value', snap => {
            _latestData = snap.val();
            if (_latestData) {
                _updateLiveStatus(_latestData);
                _followNewSession(_latestData.ts);
            }
        });

        // ── Minute data — only the last minutes; see loadFullHistory() ──
        _loadRecentMinutes();

        // ── Realtime — incremental via child_added ──
        // OLD: .on('value') re-downloaded ALL 500 entries on every new event
        //      → at 11 events/sec that's ~550 entries * 50 bytes * 11/sec = 300KB/sec!
        // NEW: .on('child_added') only downloads each new entry once.
        _realtimeRef = base.child('realtime');

        // Cleanup stale realtime records left over from crashed/unclosed sessions.
        // Runs once on profile load, silently, so orphaned data never accumulates.
        _cleanupStaleRealtime(db, profileId);

        _realtimeRef.orderByChild('ts').limitToLast(PERF.REALTIME_LIMIT)
            .on('child_added', snap => {
                const val = snap.val();
                if (val) {
                    _realtimeData.push(val);
                    _hasRealtimeData = true;
                    _lastRealtimeTs = Math.max(_lastRealtimeTs, val.ts || 0);
                    // Lightweight notify — debounced via chart throttle
                    _notifyRealtime();
                }
            });

        _realtimeRef.orderByChild('ts').limitToLast(PERF.REALTIME_LIMIT)
            .on('child_removed', snap => {
                const val = snap.val();
                if (val) {
                    const idx = _realtimeData.findIndex(d => d.ts === val.ts);
                    if (idx !== -1) _realtimeData.splice(idx, 1);
                    if (!_realtimeData.length) _hasRealtimeData = false;
                }
            });

        // Same query as above, so nothing extra is downloaded; 'value' fires after
        // the whole initial backlog has been delivered through child_added.
        _realtimeRef.orderByChild('ts').limitToLast(PERF.REALTIME_LIMIT)
            .once('value', () => {
                _realtimeLoaded = true;
                _notifyRealtime();
            }, err => console.warn('[DataManager] realtime unavailable:', err.message));
    }

    /**
     * Listen to the last minutes of each session. Listening to 'sessions' would
     * download the whole history (several MB); a shallow read gives only the ids.
     */
    async function _loadRecentMinutes() {
        const profileId = _currentProfile, db = _subscribedDb;
        const isCurrent = () => profileId === _currentProfile && db === _subscribedDb && !_historyPromise;
        _lastSessionCheck = Date.now();
        try {
            const dbUrl = localStorage.getItem('munra_firebase_url') || DEFAULT_FIREBASE_URL;
            const res = await fetch(`${dbUrl}/profiles/${encodeURIComponent(profileId)}/sessions.json?shallow=true`);
            if (!res.ok) throw new Error(`Shallow query failed: ${res.status}`);
            const ids = Object.keys(await res.json() || {});
            if (!isCurrent()) return;
            ids.filter(id => !_recentRefs.has(id)).forEach(id => {
                const query = db.ref(`profiles/${profileId}/sessions/${id}/minutes`)
                    .orderByKey().limitToLast(PERF.RECENT_MINUTES);
                _recentRefs.set(id, query);
                const minutes = {};
                _sessionsData[id] = { minutes };
                const save = snap => { minutes[snap.key] = snap.val(); _scheduleRebuild(); };
                query.on('child_added', save);
                query.on('child_changed', save);
                query.on('child_removed', snap => { delete minutes[snap.key]; _scheduleRebuild(); });
            });
            _scheduleRebuild();
        } catch (err) {
            console.warn('[DataManager] recent minutes unavailable, loading all:', err);
            if (isCurrent()) loadFullHistory();
        }
    }

    /** Live data without new minutes means that a new session started: look for it, at most once a minute. */
    function _followNewSession(latestTs) {
        if (_historyPromise || Date.now() - _lastSessionCheck < 60_000) return;
        const lastMinute = _allData.length ? _allData[_allData.length - 1].timestamp : 0;
        if (latestTs - lastMinute > 180) _loadRecentMinutes();
    }

    /**
     * Load every minute of the current profile, once, and keep it updated.
     * Only for what needs it: ranges over 15m, custom range and export.
     */
    function loadFullHistory() {
        if (_historyPromise) return _historyPromise;
        if (!_subscribedDb) return Promise.resolve();
        UIManager.showToast('Loading history…', 'info');

        _recentRefs.forEach(query => query.off());
        _recentRefs.clear();
        _sessionRef = _subscribedDb.ref(`profiles/${_currentProfile}/sessions`);

        // child events: a new minute does not download every session again.
        const save = snap => { _sessionsData[snap.key] = snap.val(); _scheduleRebuild(); };
        _sessionRef.on('child_added', save);
        _sessionRef.on('child_changed', save);
        _sessionRef.on('child_removed', snap => {
            delete _sessionsData[snap.key];
            _scheduleRebuild();
        });
        // 'value' fires after every child_added of the initial load.
        _historyPromise = _sessionRef.once('value').then(() => _rebuildAllData());
        _historyPromise.catch(err => UIManager.showToast('Error loading history: ' + err.message, 'error'));
        return _historyPromise;
    }

    /** Remove all Firebase listeners for the current profile. */
    function _unsubscribe() {
        if (_latestRef)   { _latestRef.off();   _latestRef = null; }
        if (_sessionRef)  { _sessionRef.off();  _sessionRef = null; }
        _historyPromise = null;
        _recentRefs.forEach(query => query.off());
        _recentRefs.clear();
        if (_realtimeRef) { _realtimeRef.off(); _realtimeRef = null; }
        if (_rebuildTimer) { clearTimeout(_rebuildTimer); _rebuildTimer = null; }
    }

    /** Schedule a debounced rebuild (child_added fires many times on initial load). */
    function _scheduleRebuild() {
        if (_rebuildTimer) clearTimeout(_rebuildTimer);
        _rebuildTimer = setTimeout(() => {
            _rebuildTimer = null;
            _rebuildAllData();
        }, _REBUILD_DEBOUNCE_MS);
    }

    /** Re-flatten session→minute data into _allData and notify listeners. */
    function _rebuildAllData() {
        const arr = [];
        for (const [sessionId, session] of Object.entries(_sessionsData)) {
            if (!session.minutes) continue;
            for (const [ts, data] of Object.entries(session.minutes)) {
                arr.push({ timestamp: parseInt(ts, 10), session: sessionId, ...data });
            }
        }
        arr.sort((a, b) => a.timestamp - b.timestamp);
        _allData = arr;
        _notify();
    }

    /** Update connection status indicator based on latest data age. */
    function _updateLiveStatus(latest) {
        const ageSec = Date.now() / 1000 - latest.ts;
        if (ageSec < 120) {
            UIManager.setConnectionStatus('connected', 'LIVE');
        } else if (ageSec < 3600) {
            UIManager.setConnectionStatus('connected', `${Math.floor(ageSec / 60)}m ago`);
        } else {
            UIManager.setConnectionStatus('error', `${Math.floor(ageSec / 3600)}h ago`);
        }
    }

    // ─── LTTB Downsampling ──────────────────────────────────────────────
    function downsample(data, targetPoints) {
        if (data.length <= targetPoints) return data;

        const result = [data[0]];
        const bucketSize = (data.length - 2) / (targetPoints - 2);
        let lastIdx = 0;

        for (let i = 0; i < targetPoints - 2; i++) {
            const rangeStart = Math.floor((i + 1) * bucketSize) + 1;
            const rangeEnd   = Math.min(Math.floor((i + 2) * bucketSize) + 1, data.length - 1);

            let avgX = 0, avgY = 0, avgN = 0;
            const nextEnd = Math.min(Math.floor((i + 3) * bucketSize) + 1, data.length);
            for (let j = rangeEnd; j < nextEnd; j++) {
                avgX += data[j].timestamp;
                avgY += (data[j].ec || 0);
                avgN++;
            }
            if (avgN) { avgX /= avgN; avgY /= avgN; }

            let maxArea = -1, bestIdx = rangeStart;
            const last = data[lastIdx];
            for (let j = rangeStart; j < rangeEnd; j++) {
                const area = Math.abs(
                    (last.timestamp - avgX) * ((data[j].ec || 0) - (last.ec || 0)) -
                    (last.timestamp - data[j].timestamp) * (avgY - (last.ec || 0))
                );
                if (area > maxArea) { maxArea = area; bestIdx = j; }
            }

            result.push(data[bestIdx]);
            lastIdx = bestIdx;
        }

        result.push(data[data.length - 1]);
        return result;
    }

    // ─── Startup Realtime Cleanup ───────────────────────────────────
    function _cleanupStaleRealtime(db, profileId) {
        if (!db || !profileId) return;
        const cutoff = Date.now() - PERF.REALTIME_RETENTION_MS;
        db.ref(`profiles/${profileId}/realtime`)
            .orderByChild('ts').endAt(cutoff).once('value')
            .then(snap => {
                const updates = {};
                snap.forEach(child => { updates[child.key] = null; });
                if (Object.keys(updates).length > 0) {
                    db.ref(`profiles/${profileId}/realtime`).update(updates);
                    console.log(`[DataManager] Cleaned ${Object.keys(updates).length} stale realtime records`);
                }
            })
            .catch(() => { /* non-critical, ignore permission errors on read-only profiles */ });
    }

    // ─── Storage Stats ──────────────────────────────────────────────────
    function getStorageStats() {
        let totalMinutes = 0;
        for (const session of Object.values(_sessionsData)) {
            if (session.minutes) totalMinutes += Object.keys(session.minutes).length;
        }
        return {
            minutes: totalMinutes,
            realtime: _realtimeData.length,
            connected: !!FirebaseManager.getDb()
        };
    }

    // ─── Disconnect ─────────────────────────────────────────────────────
    function disconnect() {
        _unsubscribe();
        _currentProfile = '';
        _sessionsData = {};
        _allData = [];
        _realtimeData = [];
        _latestData = null;
        _hasRealtimeData = false;
        _lastRealtimeTs = 0;
        _realtimeLoaded = false;
        _subscribedDb = null;
    }

    /**
     * Push a realtime data point directly to the in-memory buffer.
     * Uses TIME-BASED cleanup (8 min) instead of count-based.
     * This ensures 5m charts always have enough data regardless of event rate.
     */
    function pushLocalRealtime(point) {
        _realtimeData.push(point);
        _lastRealtimeTs = Math.max(_lastRealtimeTs, point.ts || 0);
        // Time-based cleanup: remove entries older than 8 minutes
        const cutoff = Date.now() - PERF.REALTIME_RETENTION_MS;
        while (_realtimeData.length > 0 && _realtimeData[0].ts < cutoff) {
            _realtimeData.shift();
        }
        _hasRealtimeData = _realtimeData.length > 0;
        _notifyRealtime();
    }

    // ─── Public API ─────────────────────────────────────────────────────
    return Object.freeze({
        getAllData,
        getRealtimeData,
        getLatestData,
        getSessionsData,
        getCurrentProfile,
        getStorageStats,
        hasRealtimeData,
        isRealtimeLoaded,
        getLastRealtimeTimestamp,
        isRealtimeExpired,
        onChange,
        onRealtimeChange,
        subscribeToProfile,
        loadFullHistory,
        disconnect,
        downsample,
        pushLocalRealtime
    });
})();
