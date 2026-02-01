using System;

public record UserRecord(int Id, string Name);

public class Store
{
    public event EventHandler? Changed;

    public event EventHandler Changed2
    {
        add { }
        remove { }
    }

    private readonly int[] _values = new int[8];

    public int this[int index]
    {
        get => _values[index];
        set => _values[index] = value;
    }

    public int Count => _values.Length;
}
