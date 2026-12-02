namespace ToyArtEngine.Server.Generation;

/// <summary>
/// The seed hierarchy (PROC-03): <c>worldSeed → chunkKey → generator → object</c> on top of
/// <see cref="SeedDerivation.DeriveSeed"/>. Bit-identical to <c>seed_hierarchy.ts</c> in
/// <c>@toyart/procgen</c>; both sides pass the shared vectors in
/// <c>schemas/fixtures/seed-hierarchy.json</c>.
/// </summary>
public static class SeedHierarchy
{
    /// <summary>The Seed of one Chunk: <c>DeriveSeed(worldSeed, "chunk", x, z)</c>.</summary>
    /// <param name="worldSeed">The world's Seed.</param>
    /// <param name="x">The Chunk Key's x coordinate.</param>
    /// <param name="z">The Chunk Key's z coordinate.</param>
    /// <returns>The Chunk's Seed.</returns>
    public static uint ChunkSeed(uint worldSeed, int x, int z) => SeedDerivation.DeriveSeed(worldSeed, "chunk", x, z);

    /// <summary>
    /// The Seed of one Generator: <c>DeriveSeed(parent, "generator", generator)</c>. The name carries
    /// no version, so a Generator Version bump does not reshuffle unrelated Seeds.
    /// </summary>
    /// <param name="parent">The parent Seed (usually a Chunk's).</param>
    /// <param name="generator">The Generator name.</param>
    /// <returns>The Generator's Seed.</returns>
    public static uint GeneratorSeed(uint parent, string generator) => SeedDerivation.DeriveSeed(parent, "generator", generator);

    /// <summary>The Seed of one object by index: <c>DeriveSeed(parent, "object", index)</c>.</summary>
    /// <param name="parent">The parent Seed (usually a Generator's).</param>
    /// <param name="index">A safe integer (±(2^53 − 1)).</param>
    /// <returns>The object's Seed.</returns>
    public static uint ObjectSeed(uint parent, long index) => SeedDerivation.DeriveSeed(parent, "object", index);

    /// <summary>The Seed of one object by Stable ID: <c>DeriveSeed(parent, "object", stableId)</c>.</summary>
    /// <param name="parent">The parent Seed (usually a Generator's).</param>
    /// <param name="stableId">The object's Stable ID.</param>
    /// <returns>The object's Seed.</returns>
    public static uint ObjectSeed(uint parent, string stableId) => SeedDerivation.DeriveSeed(parent, "object", stableId);

    /// <summary>The Seed of one Recipe step: <c>DeriveSeed(parent, "step", stepId)</c>.</summary>
    /// <param name="parent">The Recipe's Seed.</param>
    /// <param name="stepId">The step id.</param>
    /// <returns>The step's Seed.</returns>
    public static uint StepSeed(uint parent, string stepId) => SeedDerivation.DeriveSeed(parent, "step", stepId);

    /// <summary>The Seed that samples one range param: <c>DeriveSeed(parent, "param", param)</c>.</summary>
    /// <param name="parent">The Recipe's Seed.</param>
    /// <param name="param">The param name.</param>
    /// <returns>The param's Seed.</returns>
    public static uint ParamSeed(uint parent, string param) => SeedDerivation.DeriveSeed(parent, "param", param);

    /// <summary>
    /// The Seed of one variant of a placed Recipe: <c>DeriveSeed(parent, "variant", recipeName, variant)</c>.
    /// </summary>
    /// <param name="parent">The step's Seed.</param>
    /// <param name="recipeName">The placed Recipe's name.</param>
    /// <param name="variant">The variant index.</param>
    /// <returns>The variant's Seed.</returns>
    public static uint VariantSeed(uint parent, string recipeName, int variant) =>
        SeedDerivation.DeriveSeed(parent, "variant", recipeName, variant);
}
