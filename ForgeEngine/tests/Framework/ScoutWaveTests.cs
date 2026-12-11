using ForgeMap;

internal static class ScoutWaveTests
{
    internal static int Run()
    {
        var checks = 0;
        void Check(bool ok, string what) { if (!ok) throw new Exception("FAIL: " + what); checks++; }

        var doc = ScoutWaveDocuments.Read("""
        {
          "schemaVersion": "1.0.0",
          "fixed": [
            { "level": "32:A:0", "fixedEnemyId": "scout_a", "wave": "forge.wave/pack/main/1" }
          ],
          "zones": [
            { "level": "32:A:0", "dimension": 0, "layer": 0, "localIndex": 2, "wave": "forge.wave/pack/main/2" }
          ],
          "enemyTypes": [
            { "level": "32:A:0", "enemyTypeId": 20, "wave": "forge.wave/pack/main/3" }
          ]
        }
        """);

        var table = ScoutWaveTable.Combine(new[] { doc });
        var level = MapLevelReference.TryParse("32:A:0")!.Value;

        var p1 = table.Resolve(level, "scout_a", (0, 0, 2), 20u);
        Check(p1 is { Priority: 1, WaveAddress: "forge.wave/pack/main/1" }, "fixed scout override beats zone and enemy type");

        var p2 = table.Resolve(level, "other", (0, 0, 2), 20u);
        Check(p2 is { Priority: 2, WaveAddress: "forge.wave/pack/main/2" }, "zone scout override beats enemy type");

        var p3 = table.Resolve(level, null, (0, 0, 5), 20u);
        Check(p3 is { Priority: 3, WaveAddress: "forge.wave/pack/main/3" }, "enemy type override matches when fixed and zone miss");

        var p4 = table.Resolve(level, null, (0, 0, 5), 99u);
        Check(p4 is null, "unmatched scout falls through to expedition default (null)");

        return checks;
    }
}
