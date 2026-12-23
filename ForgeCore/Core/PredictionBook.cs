using System;

namespace ForgeCore;

/// <summary>How a correction or settled hit of the local player maps back to the hit request that produced it.</summary>
public enum OwnHitAttribution : byte
{
    /// <summary>No open request with an origin matched (an unpredicted hit such as fire or explosion, a request past capacity, a
    /// late settlement after timeout, or a request sent while holding no item). Counts in the player's total, not on one item.</summary>
    Unattributed = 0,
    /// <summary>Matched to one origin (the local player's wielded item that sent the request, or requests all from that item).</summary>
    Request = 1,
    /// <summary>Merged total that cannot be split back to one origin (requests from different origins settled together, or matched
    /// requests mixed with unmatched ones). Each closed prediction was rolled back to its own origin; this total belongs to none.</summary>
    Unsplit = 2,
}

/// <summary>One origin's share of closing predictions: a rollback or adjustment for a named origin, or the unsplit / unattributed
/// settled total under origin 0.</summary>
internal struct PredictionOriginDelta
{
    public long Origin;
    public float AmountDelta;
    public int KillDelta;
    public bool ShowKill;
    public bool ShowHit;
    public OwnHitAttribution Attribution;
}

/// <summary>What closing predictions changed against what was shown when they were made: the aggregate amount to add to what was
/// shown (negative: less landed than predicted), a kill to add (+1: one settled that was not predicted) or take back (-1: a predicted
/// one did not happen), whether an added kill or unpredicted hit must show now, and how the settled result maps to an origin.</summary>
internal struct PredictionClosure
{
    public float AmountDelta;
    public int KillDelta;
    public bool ShowKill;
    public bool ShowHit;
    /// <summary>Requests a settlement named that no open prediction was found for (they ran out of time, or were never held).</summary>
    public int Unmatched;
    /// <summary>The single non-zero origin the settled result maps to, or 0 when unsplit or unattributed.</summary>
    public long Origin;
    public OwnHitAttribution Attribution;
    public readonly bool Changed => AmountDelta != 0f || KillDelta != 0;
}

/// <summary>
/// The predictions this machine made of what an authority will settle, without the game: an amount taken from a subject (an
/// enemy, by a key both machines share) by each request sent with its origin (the local wielded item, or 0), held until the
/// authority's settlement closes it, it runs out of time (<see cref="TimeoutSeconds"/>) or the world ends. Every prediction is closed
/// exactly once. A settlement names how many requests it settles and closes that many of the subject's oldest (0 for an unpredicted
/// hit such as fire or explosion); a kill also cancels every remaining open prediction on that subject back to its own origin.
/// A settlement maps to an origin only when every hit it named matched open predictions of the same non-zero origin; otherwise each
/// closed prediction is rolled back to its own origin and the settled total is reported under origin 0 as unsplit or unattributed.
/// <para>The subject's level as the authority last told it (<see cref="Known"/>) less the open predictions that level does not include yet is
/// what is left (<see cref="Remaining"/>; the authority counts the requests it settled, so a level told between a settlement
/// and its arrival is not reduced twice); a request that takes the last of it predicts a kill, once per subject. A subject the authority has
/// not told of starts from the level this machine reads (the seed of <see cref="Predict"/>), which any told value
/// replaces.</para>
/// Every array is made once: predicting, settling, expiring and reading allocate nothing.
/// </summary>
internal sealed class PredictionBook
{
    public const int Entries = 256, Subjects = 128, ShownKills = 16;
    /// <summary>A prediction no settlement closed within this is closed as not landed.</summary>
    public const float TimeoutSeconds = 3f;
    /// <summary>How long a kill whose prediction ran out of time is remembered as already shown.</summary>
    public const float ShownKillSeconds = 30f;

    private struct Entry { public long Key, Origin; public float Amount, Born; public bool Open, Kill; }

    private struct Subject
    {
        public long Key;
        public bool Used, HasKnown, Seeded, KillPredicted;
        public float Known, Pending, Touched;
        public ushort Stamp;
        public int Count;
        /// <summary>The authority's wrapping count of this machine's requests it had settled on the subject: as of the level it
        /// told, and as of its latest settlement that came. Their difference is how many of the oldest open predictions the told
        /// level already includes.</summary>
        public byte KnownCount, SettledCount;
        /// <summary>Requests of the subject that ran out of time here with no settlement yet. They are older than everything
        /// open, so the authority's counts and settlements are taken against them first.</summary>
        public int Expired;
    }

    private struct Shown { public long Key; public float At; public bool Used; }

    private readonly Entry[] _entries = new Entry[Entries];
    private readonly Subject[] _subjects = new Subject[Subjects];
    private readonly Shown[] _shown = new Shown[ShownKills];
    private readonly PredictionOriginDelta[] _deltas = new PredictionOriginDelta[Entries];
    // The ring holds _count slots from _head in the order they were predicted; a closed one inside it waits for the head to pass.
    private int _head, _count, _nextShown, _deltaCount;

    /// <summary>Open predictions.</summary>
    public int Open { get; private set; }

    /// <summary>Per-origin corrections produced by the most recent <see cref="Settle"/>, <see cref="Expire"/> or <see cref="Clear"/>.
    /// Valid until the next call that closes predictions.</summary>
    public ReadOnlySpan<PredictionOriginDelta> Deltas => _deltas.AsSpan(0, _deltaCount);

    private int DeltaRow(long origin, OwnHitAttribution attribution)
    {
        for (var i = 0; i < _deltaCount; i++)
            if (_deltas[i].Origin == origin) return i;
        var at = _deltaCount++;
        _deltas[at] = new PredictionOriginDelta { Origin = origin, Attribution = attribution };
        return at;
    }

    private void AddRollback(long origin, float amount, bool kill)
    {
        if (amount == 0f && !kill) return;
        var at = DeltaRow(origin, origin != 0 ? OwnHitAttribution.Request : OwnHitAttribution.Unattributed);
        _deltas[at].AmountDelta -= amount;
        if (kill) _deltas[at].KillDelta--;
    }

    private void TrimDeltas()
    {
        var write = 0;
        for (var i = 0; i < _deltaCount; i++)
        {
            ref readonly var d = ref _deltas[i];
            if (d.AmountDelta == 0f && d.KillDelta == 0 && !d.ShowKill && !d.ShowHit) continue;
            if (write != i) _deltas[write] = d;
            write++;
        }
        _deltaCount = write;
    }

    private int Find(long key)
    {
        for (var i = 0; i < Subjects; i++)
            if (_subjects[i].Used && _subjects[i].Key == key) return i;
        return -1;
    }

    // A free row, else the row touched longest ago that holds nothing open; -1 when every row holds open predictions.
    private int Row(long key, float now)
    {
        var slot = Find(key);
        if (slot >= 0) { _subjects[slot].Touched = now; return slot; }
        var oldest = -1;
        for (var i = 0; i < Subjects; i++)
        {
            ref var s = ref _subjects[i];
            if (!s.Used) { slot = i; break; }
            if (s.Count == 0 && !s.KillPredicted && (oldest < 0 || s.Touched < _subjects[oldest].Touched)) oldest = i;
        }
        if (slot < 0) slot = oldest;
        if (slot < 0) return -1;
        _subjects[slot] = new Subject { Key = key, Used = true, Touched = now };
        return slot;
    }

    private bool WasShown(long key, float now, bool take)
    {
        for (var i = 0; i < ShownKills; i++)
        {
            ref var k = ref _shown[i];
            if (!k.Used || k.Key != key) continue;
            var live = now - k.At <= ShownKillSeconds;
            if (take || !live) k = default;
            if (live) return true;
        }
        return false;
    }

    // What is left of a subject: the told level less the open predictions it does not include yet. A level the authority told
    // after it settled some of the open requests, while those settlements are still on their way, already has them taken off.
    private float Left(int slot)
    {
        ref var s = ref _subjects[slot];
        var pending = s.Pending;
        // The requests the level includes past the last settlement are first the ones that ran out of time here.
        var included = Math.Min((sbyte)(s.KnownCount - s.SettledCount) - s.Expired, s.Count);
        for (int i = 0, at = _head; i < _count && included > 0; i++, at = (at + 1) % Entries)
            if (_entries[at].Open && _entries[at].Key == s.Key) { pending -= _entries[at].Amount; included--; }
        return Math.Max(0f, s.Known - Math.Max(0f, pending));
    }

    private void DropHead()
    {
        while (_count > 0 && !_entries[_head].Open) { _head = (_head + 1) % Entries; _count--; }
    }

    /// <summary>A request that asks <paramref name="amount"/> of <paramref name="key"/> went out under <paramref name="origin"/>
    /// (the local wielded item, or 0 for none). <paramref name="seed"/> is the subject's level as this machine reads it, used only
    /// while the authority has told none. <paramref name="before"/> is what was left before the request, <paramref name="predicted"/>
    /// what it is expected to take (never more than is left) and <paramref name="kill"/> whether it takes the last. False when the
    /// prediction could not be held (every row or the ring is in use): the answers still stand, but no settlement will be matched to it.</summary>
    public bool Predict(long key, float amount, float seed, float now, out float before, out float predicted, out bool kill, long origin = 0)
    {
        amount = Math.Max(0f, amount);
        var slot = Row(key, now);
        if (slot < 0)
        {
            before = Math.Max(0f, seed);
            predicted = Math.Min(amount, before);
            kill = false;
            return false;
        }
        ref var s = ref _subjects[slot];
        if (!s.HasKnown) { s.Known = seed; s.HasKnown = true; s.Seeded = true; }
        before = Left(slot);
        predicted = Math.Min(amount, before);
        kill = before > 0f && amount >= before && !s.KillPredicted && !WasShown(key, now, false);
        DropHead();
        if (_count == Entries) { kill = false; return false; }
        if (kill) s.KillPredicted = true;
        _entries[(_head + _count) % Entries] = new Entry { Key = key, Origin = origin, Amount = predicted, Born = now, Open = true, Kill = kill };
        _count++;
        Open++;
        s.Pending += predicted;
        s.Count++;
        return true;
    }

    /// <summary>The authority's level of <paramref name="key"/>, stamped with its send counter: one older than the value held is
    /// ignored, and a value this machine only read for itself is always replaced. <paramref name="settled"/> is the authority's
    /// wrapping count of this machine's requests on the subject that the level includes (0 from an authority that counts none).
    /// With nothing open the count is taken as settled too, so a count this book never followed (another player's before this
    /// one took its place, requests that ran out of time) cannot stand for a later prediction.</summary>
    public void Known(long key, float level, ushort stamp, float now, byte settled = 0)
    {
        var slot = Row(key, now);
        if (slot < 0) return;
        ref var s = ref _subjects[slot];
        if (s.HasKnown && !s.Seeded && (short)(stamp - s.Stamp) <= 0) return;
        s.Known = level; s.Stamp = stamp; s.HasKnown = true; s.Seeded = false; s.KnownCount = settled;
        if (s.Count == 0) { s.SettledCount = settled; s.Expired = 0; }
    }

    /// <summary>What is left of <paramref name="key"/>: the level last known less the open predictions it does not include yet.
    /// False for a subject no level is known of.</summary>
    public bool Remaining(long key, out float level)
    {
        var slot = Find(key);
        if (slot < 0 || !_subjects[slot].HasKnown) { level = 0f; return false; }
        level = Left(slot);
        return true;
    }

    /// <summary>The authority settled <paramref name="hits"/> predicted requests on <paramref name="key"/> (0 for an unpredicted
    /// hit such as fire or explosion): they took <paramref name="amount"/> in all, left <paramref name="left"/>, and
    /// <paramref name="killed"/> says the subject died of them. Closes that many of the subject's oldest predictions, and on a kill
    /// cancels every remaining open prediction of it back to its own origin. <paramref name="settled"/> is the authority's wrapping
    /// count of this machine's requests on the subject after this settlement (see <see cref="Known"/>).</summary>
    public PredictionClosure Settle(long key, int hits, float amount, bool killed, float left, ushort stamp, float now, byte settled = 0)
    {
        _deltaCount = 0;
        var closure = new PredictionClosure { AmountDelta = amount };
        var slot = Find(key);
        // Settlements come in the order the requests went out: the ones that ran out of time here are settled first, and
        // close nothing that is still open. A kill ends the subject, and with it what was still expected of it.
        var requestedHits = Math.Max(0, hits);
        var remainingHits = requestedHits;
        var late = 0;
        if (slot >= 0)
        {
            ref var s = ref _subjects[slot];
            late = Math.Min(remainingHits, s.Expired);
            s.Expired = killed ? 0 : s.Expired - late;
            remainingHits -= late;
        }
        var matchedCount = 0;
        long matchedOrigin = 0;
        var mixedOrigins = false;
        var closedKills = 0;
        for (int i = 0, at = _head; i < _count && (remainingHits > 0 || killed); i++, at = (at + 1) % Entries)
        {
            ref var e = ref _entries[at];
            if (!e.Open || e.Key != key) continue;
            e.Open = false;
            Open--;
            closure.AmountDelta -= e.Amount;
            if (e.Kill) closedKills++;
            AddRollback(e.Origin, e.Amount, e.Kill);
            if (remainingHits > 0)
            {
                remainingHits--;
                if (matchedCount == 0) matchedOrigin = e.Origin;
                else if (e.Origin != matchedOrigin) mixedOrigins = true;
                matchedCount++;
            }
        }
        var unmatched = late + remainingHits;
        closure.Unmatched = unmatched;
        DropHead();
        if (slot >= 0)
        {
            ref var s = ref _subjects[slot];
            // What stays open is what the loop left: recounted, so a settlement can never leave an amount or kill flag behind.
            s.Pending = 0f; s.Count = 0; s.KillPredicted = false;
            for (int i = 0, at = _head; i < _count; i++, at = (at + 1) % Entries)
            {
                ref var open = ref _entries[at];
                if (open.Open && open.Key == key) { s.Pending += open.Amount; s.Count++; s.KillPredicted |= open.Kill; }
            }
            if (s.Seeded || !s.HasKnown || (short)(stamp - s.Stamp) > 0) { s.Known = left; s.Stamp = stamp; s.HasKnown = true; s.Seeded = false; s.KnownCount = settled; }
            // Settlements come in order; one that a told level already rebased past does not move the count back.
            if ((sbyte)(settled - s.SettledCount) > 0) s.SettledCount = settled;
            s.Touched = now;
        }
        if (killed)
        {
            var shown = WasShown(key, now, true);
            closure.KillDelta = 1 - closedKills;
            closure.ShowKill = closedKills == 0 && !shown;
        }
        else if (closedKills > 0)
        {
            closure.KillDelta = -closedKills;
        }
        var unpredicted = requestedHits == 0 && (amount > 0f || killed);
        closure.ShowHit = (unmatched > 0 || unpredicted) && (matchedCount == 0 ? amount > 0f : closure.AmountDelta > 0f);
        OwnHitAttribution attribution;
        long settledOrigin = 0;
        if (unmatched == 0 && matchedCount > 0 && !mixedOrigins && matchedOrigin != 0)
        {
            attribution = OwnHitAttribution.Request;
            settledOrigin = matchedOrigin;
        }
        else if (matchedCount > 0 && (mixedOrigins || unmatched > 0))
        {
            attribution = OwnHitAttribution.Unsplit;
        }
        else
        {
            attribution = OwnHitAttribution.Unattributed;
        }
        closure.Origin = settledOrigin;
        closure.Attribution = attribution;
        if (amount != 0f || killed || closure.ShowKill || closure.ShowHit)
        {
            var at = DeltaRow(settledOrigin, attribution);
            _deltas[at].Attribution = attribution;
            _deltas[at].AmountDelta += amount;
            if (killed) _deltas[at].KillDelta++;
            _deltas[at].ShowKill |= closure.ShowKill;
            _deltas[at].ShowHit |= closure.ShowHit;
        }
        TrimDeltas();
        return closure;
    }

    /// <summary>Closes the oldest prediction that ran out of time, one per call: its amount (and its predicted kill, if that entry
    /// predicted it, remembered as shown so a settlement that still comes shows nothing again) is taken back under its own origin.
    /// False when none is due.</summary>
    public bool Expire(float now, out long key, out PredictionClosure closure)
    {
        _deltaCount = 0;
        closure = default;
        key = 0;
        DropHead();
        if (_count == 0 || now - _entries[_head].Born < TimeoutSeconds) return false;
        ref var e = ref _entries[_head];
        key = e.Key;
        var origin = e.Origin;
        var amount = e.Amount;
        var kill = e.Kill;
        closure.AmountDelta = -amount;
        closure.Origin = origin;
        closure.Attribution = origin != 0 ? OwnHitAttribution.Request : OwnHitAttribution.Unattributed;
        e.Open = false;
        Open--;
        var slot = Find(key);
        if (slot >= 0)
        {
            ref var s = ref _subjects[slot];
            s.Pending = Math.Max(0f, s.Pending - amount);
            s.Count--;
            s.Expired++;
            if (s.Count == 0) s.Pending = 0f;
            if (kill)
            {
                s.KillPredicted = false;
                closure.KillDelta = -1;
                _shown[_nextShown] = new Shown { Key = key, At = now, Used = true };
                _nextShown = (_nextShown + 1) % ShownKills;
            }
        }
        else if (kill)
        {
            closure.KillDelta = -1;
            _shown[_nextShown] = new Shown { Key = key, At = now, Used = true };
            _nextShown = (_nextShown + 1) % ShownKills;
        }
        AddRollback(origin, amount, kill);
        DropHead();
        return true;
    }

    /// <summary>The subject left the world: the level known of it goes (its key may name another later); what is open of it stays
    /// until settled or out of time.</summary>
    public void Forget(long key)
    {
        var slot = Find(key);
        if (slot < 0) return;
        ref var s = ref _subjects[slot];
        if (s.Count == 0 && !s.KillPredicted) { s = default; return; }
        s.HasKnown = s.Seeded = false;
        s.Known = 0f;
        s.KnownCount = s.SettledCount = 0;
        s.Expired = 0;
    }

    /// <summary>The world ended (a level, a checkpoint reload, another host): everything open is closed as not landed, with one
    /// rollback per origin in <see cref="Deltas"/>, and nothing is remembered.</summary>
    public PredictionClosure Clear()
    {
        _deltaCount = 0;
        var closure = default(PredictionClosure);
        for (int i = 0, at = _head; i < _count; i++, at = (at + 1) % Entries)
        {
            ref var e = ref _entries[at];
            if (!e.Open) continue;
            closure.AmountDelta -= e.Amount;
            if (e.Kill) closure.KillDelta--;
            AddRollback(e.Origin, e.Amount, e.Kill);
        }
        Array.Clear(_entries);
        Array.Clear(_subjects);
        Array.Clear(_shown);
        _head = _count = _nextShown = 0;
        Open = 0;
        return closure;
    }
}
