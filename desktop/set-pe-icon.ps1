param([Parameter(Mandatory=$true)][string]$Executable,[Parameter(Mandatory=$true)][string]$Icon)
$ErrorActionPreference='Stop'
$Executable=[IO.Path]::GetFullPath($Executable);$Icon=[IO.Path]::GetFullPath($Icon)
if(!(Test-Path -LiteralPath $Executable) -or !(Test-Path -LiteralPath $Icon)){throw 'PE executable or ICO is missing.'}
$code=@'
using System;
using System.IO;
using System.Runtime.InteropServices;
public static class QuotaMatePeIcon {
 [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern IntPtr BeginUpdateResource(string file, bool deleteExisting);
 [DllImport("kernel32.dll", EntryPoint="UpdateResourceW", SetLastError=true)] public static extern bool UpdateResource(IntPtr update, IntPtr type, IntPtr name, ushort language, byte[] data, uint size);
 [DllImport("kernel32.dll", SetLastError=true)] public static extern bool EndUpdateResource(IntPtr update, bool discard);
 public static void Apply(string file,string ico) {
  byte[] bytes=File.ReadAllBytes(ico);
  if(bytes.Length<22 || BitConverter.ToUInt16(bytes,0)!=0 || BitConverter.ToUInt16(bytes,2)!=1) throw new InvalidDataException("Invalid ICO header");
  int count=BitConverter.ToUInt16(bytes,4); if(count<1)throw new InvalidDataException("ICO has no images");
  byte[] group=new byte[6+14*count];Buffer.BlockCopy(bytes,0,group,0,6);
  IntPtr handle=BeginUpdateResource(file,false);if(handle==IntPtr.Zero)throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
  bool ok=false;
  try {
   for(int i=0;i<count;i++){
    int iconEntry=6+16*i,groupEntry=6+14*i;Buffer.BlockCopy(bytes,iconEntry,group,groupEntry,12);ushort resource=(ushort)(i+1);Buffer.BlockCopy(BitConverter.GetBytes(resource),0,group,groupEntry+12,2);
    uint size=BitConverter.ToUInt32(bytes,iconEntry+8);uint offset=BitConverter.ToUInt32(bytes,iconEntry+12);
    if(size==0 || offset+size>bytes.Length)throw new InvalidDataException("ICO entry is out of bounds");
    byte[] image=new byte[size];Buffer.BlockCopy(bytes,(int)offset,image,0,(int)size);
    if(!UpdateResource(handle,new IntPtr(3),new IntPtr(resource),0,image,(uint)image.Length))throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
   }
   if(!UpdateResource(handle,new IntPtr(14),new IntPtr(1),0,group,(uint)group.Length))throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
   ok=true;
  } finally { if(!EndUpdateResource(handle,!ok))throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error()); }
 }
}
'@
Add-Type -TypeDefinition $code
[QuotaMatePeIcon]::Apply($Executable,$Icon)
if((Get-Item -LiteralPath $Executable).Length -lt 1000000){throw 'PE image became implausibly small.'}
