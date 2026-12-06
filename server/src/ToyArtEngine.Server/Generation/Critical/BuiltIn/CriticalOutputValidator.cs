using System.Globalization;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Generation.Critical.BuiltIn;

/// <summary>
/// Checks Critical Data before it is cached or sent (PROC-24, M12 contract §8.4). Payloads of the
/// built-in tags (200 terrain, 201 layout, 202 placements, 203 walkable) are checked in full; every payload is
/// size-checked. A failure is TAE8945: a Generator bug.
/// </summary>
internal static class CriticalOutputValidator
{
    private const int ChunkMm = World.ChunkKey.ChunkSizeM * 1000;

    /// <summary>Throws TAE8945 when a step's payload is invalid or larger than <paramref name="maxPayloadBytes"/>.</summary>
    /// <param name="stepId">The step id, for the message.</param>
    /// <param name="generator">The Generator (<c>name@version</c>), for the message.</param>
    /// <param name="payload">The payload.</param>
    /// <param name="maxPayloadBytes">The size limit (<c>Generation:MaxPayloadBytes</c>).</param>
    /// <param name="layout">
    /// The layout a placements payload was made against (its <c>layout</c> param), so proxies are
    /// checked against its walls; null when there is none.
    /// </param>
    /// <exception cref="CriticalGenerationException">TAE8945 with every problem.</exception>
    public static void Validate(string stepId, string generator, CriticalPayload payload, int maxPayloadBytes, LayoutData? layout = null)
    {
        ArgumentNullException.ThrowIfNull(payload);
        var problems = new List<string>();
        if (payload.Bytes.Length > maxPayloadBytes)
        {
            problems.Add(string.Create(CultureInfo.InvariantCulture, $"{payload.Bytes.Length} bytes, more than the limit of {maxPayloadBytes}"));
        }

        problems.AddRange(Problems(payload.Data, layout));
        if (problems.Count > 0)
        {
            throw CriticalGenerationException.From(ServerErrors.InvalidCriticalData(stepId, generator, string.Join("; ", problems)));
        }
    }

    /// <summary>Every content problem of a built-in payload (none for other tags).</summary>
    /// <param name="payload">The payload.</param>
    /// <param name="layout">The layout a placements payload must keep clear of, or null.</param>
    /// <returns>The problems; empty when valid.</returns>
    public static IReadOnlyList<string> Problems(CriticalPayload payload, LayoutData? layout = null)
    {
        ArgumentNullException.ThrowIfNull(payload);
        return Problems(payload.Data, layout);
    }

    /// <summary>
    /// Every content problem of a built-in payload's data (none for other types). Takes the decoded
    /// object, so data that the codec's schema limits would refuse to encode can be checked too.
    /// </summary>
    /// <param name="data">The payload data (<see cref="CriticalPayload.Data"/>).</param>
    /// <param name="layout">The layout a placements payload must keep clear of, or null.</param>
    /// <returns>The problems; empty when valid.</returns>
    public static IReadOnlyList<string> Problems(object data, LayoutData? layout = null)
    {
        ArgumentNullException.ThrowIfNull(data);
        var problems = new List<string>();
        switch (data)
        {
            case TerrainData terrain:
                CheckTerrain(terrain, problems);
                break;
            case LayoutData grid:
                CheckLayout(grid, problems);
                break;
            case PlacementData placements:
                CheckPlacements(placements, layout, problems);
                break;
            case WalkableData walkable:
                CheckWalkable(walkable, problems);
                break;
        }

        return problems;
    }

    private static void CheckTerrain(TerrainData terrain, List<string> problems)
    {
        long cells = (long)terrain.Samples * terrain.Samples;
        if (terrain.Samples is < 2 or > 129)
        {
            problems.Add(Text($"samples {terrain.Samples} is outside 2..129"));
        }

        if (terrain.Heights.Length != cells * 2)
        {
            problems.Add(Text($"heights has {terrain.Heights.Length} bytes, samples² · 2 is {cells * 2}"));
        }

        if (terrain.Materials.Length != cells)
        {
            problems.Add(Text($"materials has {terrain.Materials.Length} bytes, samples² is {cells}"));
        }

        if (terrain.StepMm < 1 || (long)terrain.BaseMm + (65535L * terrain.StepMm) > int.MaxValue)
        {
            problems.Add(Text($"heights do not decode within int32 (baseMm {terrain.BaseMm}, stepMm {terrain.StepMm})"));
        }

        foreach (var material in terrain.Materials)
        {
            if (material >= terrain.MaterialNames.Length)
            {
                problems.Add(Text($"material index {material} has no name"));
                break;
            }
        }
    }

    private static void CheckLayout(LayoutData layout, List<string> problems)
    {
        if (layout.Cells.Length != (long)layout.Columns * layout.Rows)
        {
            problems.Add(Text($"cells has {layout.Cells.Length} bytes, columns · rows is {(long)layout.Columns * layout.Rows}"));
        }

        foreach (var cell in layout.Cells)
        {
            if (cell > LayoutCells.Door)
            {
                problems.Add(Text($"cell value {cell} is not a layout cell (0..4)"));
                break;
            }
        }

        foreach (var room in layout.Rooms)
        {
            if (room.X < 0 || room.Z < 0 || room.Width < 1 || room.Depth < 1
                || (long)room.X + room.Width > layout.Columns || (long)room.Z + room.Depth > layout.Rows)
            {
                problems.Add(Text($"room {room.Id} ({room.X}, {room.Z}, {room.Width} × {room.Depth}) is not inside the {layout.Columns} × {layout.Rows} grid"));
            }
        }
    }

    private static void CheckPlacements(PlacementData placements, LayoutData? layout, List<string> problems)
    {
        var ids = new SortedSet<uint>();
        foreach (var item in placements.Objects)
        {
            if (!ids.Add(item.Id))
            {
                problems.Add(Text($"object id {item.Id} is used twice"));
            }

            if (item.XMm is < 0 or > ChunkMm || item.ZMm is < 0 or > ChunkMm)
            {
                problems.Add(Text($"object {item.Id} at ({item.XMm}, {item.ZMm}) mm is outside the Chunk"));
            }

            var proxy = item.Proxy;
            if (proxy is null || proxy.XMm is < 0 or > PlacementKind.MaxProxyMm || proxy.YMm is < 0 or > PlacementKind.MaxProxyMm
                || proxy.ZMm is < 0 or > PlacementKind.MaxProxyMm)
            {
                problems.Add(Text($"object {item.Id} has a proxy larger than 64 m"));
                continue;
            }

            if (item.Type == PlacementsGenerator.SpawnPointType && proxy.Kind != ProxyKind.None)
            {
                problems.Add(Text($"spawn point {item.Id} has a {proxy.Kind} proxy, it must have none"));
            }

            if (layout is not null && proxy.Kind != ProxyKind.None
                && !PlacementPlacer.IsClearOfWalls(layout, item.XMm, item.ZMm, PlacementKind.Footprint(proxy)))
            {
                problems.Add(Text($"the proxy of object {item.Id} overlaps a wall cell"));
            }
        }
    }

    private static void CheckWalkable(WalkableData walkable, List<string> problems)
    {
        if (walkable.CellSizeMm < 1 || walkable.Width < 1 || walkable.Depth < 1)
        {
            problems.Add(Text($"walkable grid {walkable.Width} × {walkable.Depth} with {walkable.CellSizeMm} mm cells is empty"));
        }

        if (walkable.Cells.Length != (long)walkable.Width * walkable.Depth)
        {
            problems.Add(Text($"cells has {walkable.Cells.Length} bytes, width · depth is {(long)walkable.Width * walkable.Depth}"));
        }
    }

    private static string Text(FormattableString text) => text.ToString(CultureInfo.InvariantCulture);
}
