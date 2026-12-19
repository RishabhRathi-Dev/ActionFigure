using System;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

// Only .NET Framework and the compiled runtime DLL are required.
internal static class Probe
{
    private const string Library = "actionfigure_runtime";
    private const int Ok = 0, WrongTick = 2, Rejected = 3;
    private const uint Separated = 1, Sticking = 2;

    [StructLayout(LayoutKind.Sequential)]
    private struct Input
    {
        public double DownwardForce, Capacity, Excitation, Friction;
        public uint Substeps, Shelf;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Sample
    {
        public ulong Tick;
        public uint Support, Reserved;
        public double ShoulderDelta, ElbowDelta, WristDelta;
        public double ShoulderRate, ElbowRate, WristRate;
        public double Activation, Fibre, Tension;
        public double NormalForce, TangentForce, MarkerError, ShoulderShortfall;
    }

    private sealed class Session : SafeHandleZeroOrMinusOneIsInvalid
    {
        public Session() : base(true) {}
        protected override bool ReleaseHandle()
        {
            af_release_v1(handle);
            return true;
        }
    }

    [DllImport(Library, CallingConvention = CallingConvention.Cdecl, ExactSpelling = true)]
    private static extern Session af_create_v1();
    [DllImport(Library, CallingConvention = CallingConvention.Cdecl, ExactSpelling = true)]
    private static extern void af_release_v1(IntPtr arm);
    [DllImport(Library, CallingConvention = CallingConvention.Cdecl, ExactSpelling = true)]
    private static extern int af_advance_v1(Session arm, ulong tick, ref Input input);
    [DllImport(Library, CallingConvention = CallingConvention.Cdecl, ExactSpelling = true)]
    private static extern int af_read_v1(Session arm, out Sample output);

    private static void Check(bool ok, string message)
    {
        if (!ok) throw new InvalidOperationException(message);
    }

    private static Sample Read(Session arm)
    {
        Sample sample;
        Check(af_read_v1(arm, out sample) == Ok, "Read failed");
        return sample;
    }

    private static Sample Replay()
    {
        using (Session arm = af_create_v1())
        {
            Check(!arm.IsInvalid && Read(arm).Tick == 0, "Bad initial state");
            Input input = new Input { DownwardForce = 10, Capacity = 270, Excitation = 1,
                                      Friction = 0.30, Substeps = 1, Shelf = 1 };
            Check(af_advance_v1(arm, 1, ref input) == Ok, "First step failed");
            Sample first = Read(arm);
            Check(first.Tick == 1 && first.Support == Sticking &&
                  Math.Abs(first.WristRate - 0.0452994553) < 1e-9 &&
                  Math.Abs(first.ShoulderShortfall - 5.82525) < 1e-9, "Wrong sample");
            input.DownwardForce = -10;
            Check(af_advance_v1(arm, 1, ref input) == WrongTick, "Duplicate step accepted");
            input.Substeps = 0;
            Check(af_advance_v1(arm, 2, ref input) == Rejected, "Invalid input accepted");
            Check(first.Equals(Read(arm)), "Rejected step changed published state");
            input.Substeps = 1;
            Check(af_advance_v1(arm, 2, ref input) == Ok, "Retry failed");
            Sample second = Read(arm);
            Check(second.Tick == 2 && second.Support == Separated && second.NormalForce == 0,
                  "Load reversal failed");
            return second;
        }
    }

    private static int Main()
    {
        try
        {
            Check(Marshal.SizeOf(typeof(Input)) == 40 && Marshal.SizeOf(typeof(Sample)) == 120,
                  "Incompatible record layouts");
            Check(Replay().Equals(Replay()), "Replay changed across session lifetimes");
            return 0;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error);
            return 1;
        }
    }
}
