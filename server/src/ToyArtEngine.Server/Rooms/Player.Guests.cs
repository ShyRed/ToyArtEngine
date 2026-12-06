using System.Globalization;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Guest seats (M20 §11.1, ADR 0102): Local Players 1–3 of a connection join its primary Player's
/// Room as Players of their own, with their own Player id and Player Character, the primary's
/// Account, connection and lifetime, and no Resume Token. The primary Player lists its guest seats;
/// the Room manager adds and removes them under its lock.
/// </summary>
internal sealed partial class Player
{
    /// <summary>The most Players one connection carries: the primary and three guest seats (M20 invariant 8).</summary>
    public const int MaxPlayersPerConnection = 4;

    private readonly Player?[] _guests = new Player?[MaxPlayersPerConnection];

    /// <summary>Creates the guest seat <paramref name="seat"/> of <paramref name="primary"/>.</summary>
    /// <param name="playerId">The per-process Player id of the guest seat.</param>
    /// <param name="primary">The primary Player whose connection carries the seat.</param>
    /// <param name="seat">The Local Player slot, 1–3.</param>
    public Player(int playerId, Player primary, int seat)
        : this(playerId, (primary ?? throw new ArgumentNullException(nameof(primary))).AccountId, GuestDisplayName(primary.DisplayName, seat))
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(seat, 1);
        ArgumentOutOfRangeException.ThrowIfGreaterThanOrEqual(seat, MaxPlayersPerConnection);
        if (primary.IsGuestSeat)
        {
            throw new ArgumentException("A guest seat cannot carry guest seats of its own.", nameof(primary));
        }

        Seat = seat;
        Primary = primary;
    }

    /// <summary>The Local Player slot: 0 for a primary Player, 1–3 for a guest seat.</summary>
    public int Seat { get; }

    /// <summary>The primary Player of a guest seat; null for a primary Player.</summary>
    public Player? Primary { get; }

    /// <summary>True for a guest seat.</summary>
    public bool IsGuestSeat => Primary is not null;

    /// <summary>The key of this Player's Room seat: the Account id for a primary, <c>accountId#seat</c> for a guest seat.</summary>
    public string SeatKey => IsGuestSeat ? SeatKeyOf(AccountId, Seat) : AccountId;

    /// <summary>This primary Player's guest seats in slot order (a copy; empty for a guest seat).</summary>
    public IReadOnlyList<Player> Guests
    {
        get
        {
            lock (_gate)
            {
                return [.. _guests.OfType<Player>()];
            }
        }
    }

    /// <summary>The seat key of guest seat <paramref name="seat"/> of <paramref name="accountId"/>.</summary>
    /// <param name="accountId">The Account.</param>
    /// <param name="seat">The slot, 1–3.</param>
    /// <returns><c>accountId#seat</c>.</returns>
    public static string SeatKeyOf(string accountId, int seat) =>
        string.Create(CultureInfo.InvariantCulture, $"{accountId}#{seat}");

    /// <summary>The display name of a guest seat: the primary's name and the Player number, e.g. <c>"Ada (P2)"</c>.</summary>
    /// <param name="primaryName">The primary Player's display name.</param>
    /// <param name="seat">The slot, 1–3.</param>
    /// <returns>The derived name.</returns>
    public static string GuestDisplayName(string primaryName, int seat) =>
        string.Create(CultureInfo.InvariantCulture, $"{primaryName} (P{seat + 1})");

    /// <summary>The guest seat in slot <paramref name="seat"/> of this primary Player, or null.</summary>
    /// <param name="seat">The slot, 1–3.</param>
    /// <returns>The guest seat.</returns>
    public Player? GuestAt(int seat)
    {
        if (seat < 1 || seat >= MaxPlayersPerConnection)
        {
            return null;
        }

        lock (_gate)
        {
            return _guests[seat];
        }
    }

    /// <summary>
    /// The Player of this connection a message's <c>playerId</c> names: 0 or this Player's id is this
    /// Player, a guest seat's id is that guest seat; any other id gives null (the message is malformed).
    /// </summary>
    /// <param name="playerId">The <c>playerId</c> field.</param>
    /// <returns>The Player, or null.</returns>
    public Player? ConnectionPlayer(int playerId)
    {
        if (playerId == 0 || playerId == PlayerId)
        {
            return this;
        }

        lock (_gate)
        {
            foreach (var guest in _guests)
            {
                if (guest is not null && guest.PlayerId == playerId)
                {
                    return guest;
                }
            }
        }

        return null;
    }

    /// <summary>Records <paramref name="guest"/> in its slot (the Room manager, under its lock).</summary>
    /// <param name="guest">A guest seat of this Player.</param>
    internal void SetGuest(Player guest)
    {
        lock (_gate)
        {
            _guests[guest.Seat] = guest;
        }
    }

    /// <summary>Forgets the guest seat in slot <paramref name="seat"/> (the Room manager, under its lock).</summary>
    /// <param name="seat">The slot.</param>
    /// <returns>The removed guest seat, or null.</returns>
    internal Player? RemoveGuest(int seat)
    {
        lock (_gate)
        {
            var guest = _guests[seat];
            _guests[seat] = null;
            return guest;
        }
    }
}
