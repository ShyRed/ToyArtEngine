using ToyArtEngine.Server.Gameplay;
using ToyGame.Server.Generated;

namespace ToyGame.Server.Rules;

/// <summary>
/// The server's check of the <c>Bump</c> Entity message: a push on a car or box goes on to the
/// Player who simulates that Entity, unless it is implausibly strong (more than
/// <see cref="MaxPushSpeed"/>), which a cheating client could use to fling other Players' toys.
/// </summary>
public sealed class BumpHandler : IEntityMessageHandler<BumpMessage>
{
    /// <summary>The strongest push delivered, in metres per second.</summary>
    public const double MaxPushSpeed = 5;

    /// <inheritdoc/>
    public EntityMessageVerdict Handle(EntityMessageContext context, BumpMessage message)
    {
        ArgumentNullException.ThrowIfNull(message);
        return IsPlausible(message) ? EntityMessageVerdict.Deliver : EntityMessageVerdict.Drop;
    }

    /// <summary>True when the push is finite and at most <see cref="MaxPushSpeed"/> long.</summary>
    /// <param name="message">The push.</param>
    /// <returns>Whether it may be delivered.</returns>
    public static bool IsPlausible(BumpMessage message)
    {
        ArgumentNullException.ThrowIfNull(message);
        var speed = Math.Sqrt((message.X * message.X) + (message.Z * message.Z));
        return double.IsFinite(speed) && speed <= MaxPushSpeed;
    }
}
