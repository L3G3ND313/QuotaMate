using System;
using System.IO;
using System.IO.Compression;
using System.Diagnostics;
using System.Reflection;
using System.Security.Cryptography;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using System.Drawing;
using System.Linq;
using System.Text;
using Microsoft.Win32;
[assembly:AssemblyVersion("0.2.3.0")]
[assembly:AssemblyProduct("QuotaMate")]
class QuotaMate{
 [DllImport("kernel32.dll",SetLastError=true)]static extern bool IsWow64Process2(IntPtr h,out ushort process,out ushort native);
 static string version="0.2.3",here=AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\'),arch;
 static bool quiet;
 static string P(string a,string b){return Path.Combine(a,b);}
 static void Guard(bool good,string message){if(!good)throw new Exception(message);}
 static string Detect(ushort code){if(code==0x8664)return "x64";if(code==0xaa64)return "arm64";throw new Exception("پردازنده باید x64 یا ARM64 باشد.");}
 static int Build(){return int.Parse((string)Registry.GetValue(@"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows NT\CurrentVersion","CurrentBuildNumber","0"));}
 static void CheckSpace(long available,long required){Guard(available>=required,"فضای آزاد کافی نیست.");}
 static void CheckDir(string p,long space,bool create){
 Guard(Path.IsPathRooted(p)&&p.Length>3&&p.Length<155&&p[1]==':'&&p[2]=='\\'&&Path.GetFullPath(p).TrimEnd('\\').Equals(p,StringComparison.OrdinalIgnoreCase),"مسیر کامل و کوتاه یک پوشهٔ محلی را انتخاب کنید.");
 var disk=new DriveInfo(Path.GetPathRoot(p));Guard(disk.IsReady&&(disk.DriveType==DriveType.Fixed||disk.DriveType==DriveType.Removable),"درایو محلی در دسترس نیست.");
 CheckSpace(disk.AvailableFreeSpace,space);
 for(var d=new DirectoryInfo(p);d!=null;d=d.Parent)Guard(!d.Exists||(d.Attributes&FileAttributes.ReparsePoint)==0,"مسیر پیوندی مجاز نیست.");
 if(create){Directory.CreateDirectory(p);using(var f=new FileStream(P(p,".qm-"+Guid.NewGuid()),FileMode.CreateNew,FileAccess.Write,FileShare.None,4096,FileOptions.DeleteOnClose)){}}
 else Guard(Directory.Exists(p),"پوشهٔ انتخابی در دسترس نیست.");
 }
 static string Hash(Stream stream){using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","");}
 static string Hash(string file){using(var stream=File.OpenRead(file))return Hash(stream);}
 static string Safe(string folder,string rel){
 Guard(!Path.IsPathRooted(rel)&&!rel.Contains(":")&&!rel.Contains(".."),"مسیر نامعتبر در بسته.");
 string file=Path.GetFullPath(P(folder,rel));Guard(file.StartsWith(folder+"\\",StringComparison.OrdinalIgnoreCase),"مسیر نامعتبر.");
 for(var p=Directory.GetParent(file);p!=null;p=p.Parent)Guard(!p.Exists||(p.Attributes&FileAttributes.ReparsePoint)==0,"پیوند مجاز نیست.");
 Guard(!File.Exists(file)||(File.GetAttributes(file)&FileAttributes.ReparsePoint)==0,"پیوند مجاز نیست.");return file;
 }
 static string Choose(string label,string current){
 using(var dialog=new FolderBrowserDialog()){dialog.Description=label;dialog.SelectedPath=current;return dialog.ShowDialog()==DialogResult.OK?dialog.SelectedPath:current;}
 }
 static void Shortcut(string link,string target,string working,string description){
 Type shellType=Type.GetTypeFromProgID("WScript.Shell");Guard(shellType!=null,"ساخت میانبر در ویندوز در دسترس نیست.");object shell=Activator.CreateInstance(shellType);
 object shortcut=shellType.InvokeMember("CreateShortcut",BindingFlags.InvokeMethod,null,shell,new object[]{link});Type t=shortcut.GetType();
 t.InvokeMember("TargetPath",BindingFlags.SetProperty,null,shortcut,new object[]{target});
 t.InvokeMember("WorkingDirectory",BindingFlags.SetProperty,null,shortcut,new object[]{working});
 t.InvokeMember("IconLocation",BindingFlags.SetProperty,null,shortcut,new object[]{target+",0"});
 t.InvokeMember("Description",BindingFlags.SetProperty,null,shortcut,new object[]{description});
 t.InvokeMember("Save",BindingFlags.InvokeMethod,null,shortcut,null);
 Marshal.FinalReleaseComObject(shortcut);Marshal.FinalReleaseComObject(shell);
 }
 static void Shortcuts(string[] paths,bool desktop){
 string app=paths[0],target=P(app,"QuotaMate.exe"),desk=Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),programs=Environment.GetFolderPath(Environment.SpecialFolder.Programs),menu=P(programs,"QuotaMate");
 Guard(Directory.Exists(desk)&&Directory.Exists(programs),"مسیر دسکتاپ یا منوی شروع پیدا نشد.");Directory.CreateDirectory(menu);
 if(desktop)Shortcut(P(desk,"QuotaMate.lnk"),target,app,"QuotaMate — مدیریت مصرف و سهمیه");
 Shortcut(P(menu,"QuotaMate.lnk"),target,app,"QuotaMate — مدیریت مصرف و سهمیه");
 }
 static bool Confirm(string msg){return MessageBox.Show(msg,"QuotaMate",MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2,MessageBoxOptions.RtlReading)==DialogResult.Yes;}
 static void Info(string msg){MessageBox.Show(msg,"QuotaMate",MessageBoxButtons.OK,MessageBoxIcon.Information,MessageBoxDefaultButton.Button1,MessageBoxOptions.RtlReading);}
 static void Save(string dir,string[] paths){var target=P(dir,"storage.ini");string tmp=target+"."+Guid.NewGuid();File.WriteAllLines(tmp,paths,Encoding.UTF8);if(File.Exists(target))File.Replace(tmp,target,null);else File.Move(tmp,target);}
 static string[] Load(){var c=File.ReadAllLines(P(here,"storage.ini"));Guard(c.Length==4&&c[0].Equals(here,StringComparison.OrdinalIgnoreCase),"تنظیمات نصب معتبر نیست. نصب را تعمیر کنید.");return c;}
 static void Extract(string dest,Stream input){
 using(var zip=new ZipArchive(input,ZipArchiveMode.Read)){
 foreach(var e in zip.Entries){string f=Safe(dest,e.FullName);
 if(e.Name.Length==0){Directory.CreateDirectory(f);continue;}
 Directory.CreateDirectory(Path.GetDirectoryName(f));e.ExtractToFile(f);}
 }
 foreach(var line in File.ReadAllLines(P(dest,"files.sha256"))){string file=Safe(dest,line.Substring(65));Guard(Hash(file)==line.Substring(0,64),"اعتبار فایل نصب تأیید نشد.");}
 }
 static void Install(string[] paths){
 string dest=paths[0];
 for(int i=0;i<paths.Length;i++){paths[i]=paths[i].Trim().TrimEnd('\\');CheckDir(paths[i],i==0?550000000:32000000,true);}
 dest=paths[0];
 foreach(string other in paths.Skip(1))Guard(!(other+"\\").StartsWith(dest+"\\",StringComparison.OrdinalIgnoreCase)&&!(dest+"\\").StartsWith(other+"\\",StringComparison.OrdinalIgnoreCase),"محل داده و پشتیبان را خارج از پوشهٔ برنامه انتخاب کنید.");
 Guard(!paths[1].Equals(paths[2],StringComparison.OrdinalIgnoreCase),"مسیر پشتیبان و داده باید جدا باشند.");
 bool prior=File.Exists(P(dest,"storage.ini"))&&File.Exists(P(dest,"files.sha256"));
 if(prior){
 Guard(!Running(dest),"ابتدا از منوی سینی برنامه خارج شوید.");
 string[] old=File.ReadAllLines(P(dest,"storage.ini"));Guard(File.Exists(P(paths[1],".quotamate")),"فضای قبلی داده را متصل کنید.");
 Guard(old.Length==4&&old[1].Equals(paths[1],StringComparison.OrdinalIgnoreCase),"برای انتقال داده‌ها از گزینهٔ مدیریت محل داده استفاده کنید.");
 }
 if(!prior&&Directory.EnumerateFileSystemEntries(dest).Any()){
 Guard(File.Exists(P(dest,"QuotaMate.exe"))&&File.Exists(P(dest,"manifest.json")),"پوشهٔ نصب باید خالی باشد.");
 dest+="-"+version;paths[0]=dest;Guard(!Directory.Exists(dest),"پوشهٔ نسخهٔ جدید موجود است. مسیر آن را برای تعمیر انتخاب کنید.");CheckDir(dest,550000000,true);
 }
 string stage=dest+".install-"+Guid.NewGuid().ToString("N");Directory.CreateDirectory(stage);
 using(var input=Assembly.GetExecutingAssembly().GetManifestResourceStream(arch+".zip")){
 Guard(input!=null,"بستهٔ مناسب پردازنده یافت نشد.");Extract(stage,input);
 }
 Save(stage,paths);
 string marker=P(paths[1],".quotamate");
 if(!File.Exists(marker)){
 Guard(!Directory.EnumerateFileSystemEntries(paths[1]).Any()||Directory.GetFiles(paths[1],"*.sqlite").Length>0&&File.Exists(P(paths[1],"Local State")),"پوشهٔ داده باید خالی یا متعلق به کوتامیت باشد.");
 File.WriteAllText(marker,Guid.NewGuid().ToString("N"));
 }
 string previous=dest+".previous-"+Guid.NewGuid().ToString("N");
 if(prior)Directory.Move(dest,previous);else Directory.Delete(dest,false);
 try{Directory.Move(stage,dest);}catch{if(prior)Directory.Move(previous,dest);throw;}
 }
 static bool Running(string dir){foreach(var p in Process.GetProcessesByName("QuotaMateCore")){try{if(p.MainModule.FileName.StartsWith(dir+"\\",StringComparison.OrdinalIgnoreCase))return true;}catch{return true;}}return false;}
 static void Installer(){
 var local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
 var parent=P(local,"QuotaMate");string[] paths={P(parent,"App"),P(parent,"Storage"),P(parent,"Backup"),P(parent,"Export")};
 using(var w=new Form()){
 w.Text="QuotaMate  •  "+version+"  /  "+arch;w.Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);w.StartPosition=FormStartPosition.CenterScreen;w.RightToLeft=RightToLeft.Yes;w.Font=new Font("Tahoma",10);w.AutoScaleMode=AutoScaleMode.Dpi;w.ClientSize=new Size(650,470);w.FormBorderStyle=FormBorderStyle.FixedDialog;w.MaximizeBox=false;
 w.Controls.Add(new Label{Text="نصب یا تعمیر کوتامیت   •   پایش مستقل مصرف",Left=20,Top=16,Width=610,Height=34,Font=new Font("Tahoma",14,FontStyle.Bold)});
 var inputs=new TextBox[4];string[] labels={"نصب برنامه","داده‌های خصوصی","نسخه‌های پشتیبان","خروجی گزارش‌ها"};
 for(int j=0;j<4;j++){int i=j;int y=62+j*64;
 w.Controls.Add(new Label{Text=labels[i],Left=22,Top=y,Width=606});
 inputs[i]=new TextBox{Left=115,Top=y+24,Width=512,Text=paths[i],RightToLeft=RightToLeft.No};
 w.Controls.Add(inputs[i]);var btn=new Button{Text="انتخاب",Left=20,Top=y+21,Width=90,Height=30};btn.Click+=(s,e)=>{inputs[i].Text=Choose(labels[i],inputs[i].Text);if(i==0&&File.Exists(P(inputs[0].Text,"storage.ini"))){var old=File.ReadAllLines(P(inputs[0].Text,"storage.ini"));if(old.Length==4)for(int k=1;k<4;k++)inputs[k].Text=old[k];}};w.Controls.Add(btn);}
 var desktop=new CheckBox{Text="ایجاد میانبر روی دسکتاپ",Checked=true,Left=320,Top=326,Width=306};
 var run=new CheckBox{Text="اجرای برنامه پس از نصب",Checked=true,Left=320,Top=354,Width=306};
 var go=new Button{Text="نصب و بررسی فایل‌ها",Left=398,Top=408,Width=227,Height=40};
 var cancel=new Button{Text="انصراف",Left=22,Top=408,Width=96,Height=40,DialogResult=DialogResult.Cancel};
 go.Click+=(s,e)=>{go.Enabled=false;try{for(int j=0;j<4;j++)paths[j]=inputs[j].Text;go.Text="در حال نصب…";w.Refresh();Install(paths);Shortcuts(paths,desktop.Checked);Info("نصب و بررسی فایل‌ها انجام شد.\n"+paths[0]);if(run.Checked)Process.Start(P(paths[0],"QuotaMate.exe"));else Process.Start("explorer.exe","\""+paths[0]+"\"");w.Close();}catch(Exception ex){Info("نصب ناموفق بود. مسیرها، مجوز نوشتن و فضای آزاد را بررسی کنید.\n"+ex.Message);go.Enabled=true;go.Text="تلاش دوباره";}};
 w.Controls.Add(desktop);w.Controls.Add(run);w.Controls.Add(go);w.Controls.Add(cancel);w.CancelButton=cancel;w.ShowDialog();}
 }
 static void Launch(string[] c,bool diagnose){
 Guard(File.Exists(P(c[1],".quotamate")),"فضای داده پیدا نشد. درایو اصلی را متصل کنید یا از گزینهٔ بازیابی استفاده کنید.");
 CheckDir(c[1],1000000,false);
 Guard(File.Exists(P(here,"QuotaMateCore.exe")),"نصب کامل نیست. نصب‌کننده را برای تعمیر باز کنید.");string data=c[1];string temp=P(data,"Temp");string log=P(data,"Logs");
 Directory.CreateDirectory(log);Directory.CreateDirectory(temp);
 if(diagnose){data=P(temp,"diagnostic-"+Guid.NewGuid().ToString("N"));Directory.CreateDirectory(data);}
 var psi=new ProcessStartInfo(P(here,"QuotaMateCore.exe"),"--user-data-dir=\""+data+"\" --disk-cache-dir=\""+P(data,"Cache")+"\""+(diagnose?" --qm-diagnostics":""));
 psi.UseShellExecute=false;psi.WorkingDirectory=here;
 var env=psi.EnvironmentVariables;env["QM_INSTALLED"]="1";env["QM_SCOPE"]="unresolved";env["QM_ROOT"]=c[1];env["QM_DATA"]=data;env["QM_BACKUP"]=c[2];env["QM_EXPORT"]=c[3];env["QM_ARCH"]=arch;env["QM_BUILD"]=Build().ToString();
 env["QM_DEFAULT"]=P(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),".codex");env["QM_SOURCE"]=env["CODEX_HOME"]??env["QM_DEFAULT"];
 env["TEMP"]=env["TMP"]=env["TMPDIR"]=env["SQLITE_TMPDIR"]=temp;env["QM_CLI_APPS"]=env["LOCALAPPDATA"];env["APPDATA"]=env["LOCALAPPDATA"]=data;
 env.Remove("ELECTRON_RUN_AS_NODE");env.Remove("NODE_OPTIONS");
 using(var p=Process.Start(psi)){if(diagnose){p.WaitForExit();string result=P(log,"diagnostic-"+Path.GetFileName(data)+".md");Guard(File.Exists(result),"گزارش تشخیص ایجاد نشد.");if(!quiet)Info(File.ReadAllText(result)+"\n"+result);Guard(!File.ReadAllText(result).Contains("FAIL"),"خطای آزمون");}}
 }
 static void CopyVerified(string src,string dest){
 Guard(!Directory.Exists(dest),"مقصد از قبل موجود است.");Directory.CreateDirectory(dest);
 foreach(string f in Directory.GetFiles(src)){
 string name=Path.GetFileName(f);if(name.Contains(".sqlite")){var db=P(src,name.Substring(0,name.IndexOf(".sqlite"))+".sqlite");if(!File.Exists(db)||!File.Exists(db+".qm-owner")||File.ReadAllText(db+".qm-owner")!="QuotaMate")continue;}
 if(!(name.EndsWith(".sqlite")||name.EndsWith(".sqlite-wal")||name.EndsWith(".sqlite.pair")||name.EndsWith(".sqlite.qm-owner")||name.EndsWith(".sqlite.json")||name=="active.json"||name==".quotamate"||name=="Local State"))continue;
 string safe=Safe(src,name);File.Copy(safe,P(dest,name));Guard(Hash(safe)==Hash(P(dest,name)),"بررسی کپی انجام نشد.");}
 }
 static void Migrate(string[] c,string parent){
 Guard(!Running(here),"از برنامه خارج شوید.");CheckDir(c[1],0,false);CheckDir(c[2],0,false);CheckDir(parent,0,false);
 var backup=P(c[2],"Migration-"+Guid.NewGuid().ToString("N"));string target=P(parent,"QuotaMate-Data");
 CopyVerified(c[1],backup);CopyVerified(backup,target);c[1]=target;Save(here,c);
 }
 static void Uninstall(string[] c,bool remove){
 Guard(!Running(here),"ابتدا برنامه را کاملاً ببندید.");
 if(remove){Guard(File.Exists(P(c[1],".quotamate")),"محل داده معتبر نیست.");var backup=P(c[2],"BeforeRemoval-"+Guid.NewGuid().ToString("N"));CopyVerified(c[1],backup);foreach(var f in Directory.GetFiles(backup)){var name=Path.GetFileName(f);if(name=="Local State")continue;var original=Safe(c[1],name);if(Hash(f)==Hash(original))File.Delete(original);}}
 string run=@"Software\Microsoft\Windows\CurrentVersion\Run";
 using(var read=Registry.CurrentUser.OpenSubKey(run,false)){string existing=read==null?null:read.GetValue("QuotaMate") as string;
 if(existing!=null&&existing.Contains(P(here,"QuotaMate.exe"))){using(var reg=Registry.CurrentUser.OpenSubKey(run,true)){if(reg!=null)reg.DeleteValue("QuotaMate",false);}}}
 foreach(var line in File.ReadAllLines(P(here,"files.sha256"))){string f=Safe(here,line.Substring(65));if(File.Exists(f)&&Hash(f)==line.Substring(0,64)&&!f.Equals(Assembly.GetExecutingAssembly().Location,StringComparison.OrdinalIgnoreCase))File.Delete(f);}
 }
 [STAThread] static int Main(string[] args){
 quiet=args.Length>0&&(args[0].StartsWith("--test")||args[0]=="--install");
 try{
 Application.EnableVisualStyles();
 Guard(Convert.ToInt32(Registry.GetValue(@"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full","Release",0))>=528040,"چارچوب دات‌نت ۴٫۸ ویندوز لازم است. به‌روزرسانی ویندوز را بررسی کنید.");Guard(Build()>=19045,"ویندوز ۱۰ نسخهٔ 22H2 یا ویندوز ۱۱ لازم است.");
 ushort process,native;Guard(IsWow64Process2(Process.GetCurrentProcess().Handle,out process,out native),"معماری ویندوز شناسایی نشد.");arch=Detect(native);
#if SETUP
 if(quiet){
 if(args[0]=="--install"){Guard(args.Length==5,"مسیرهای نصب باید شامل برنامه، داده، پشتیبان و خروجی باشند.");string[] installPaths=args.Skip(1).Take(4).ToArray();Install(installPaths);Shortcuts(installPaths,true);return 0;}
 if(args[0]=="--test-arch"){Guard(Detect(0xaa64)=="arm64"&&Detect(0x8664)=="x64","خطای معماری");try{Detect(0x14c);return 5;}catch{}try{CheckSpace(20,25);return 6;}catch{}try{Extract(Path.GetTempPath(),new MemoryStream(new byte[8]));return 7;}catch{}return 0;}
 string p=Path.GetFullPath(args[1]);string[] targets={P(p,"برنامه من"),P(p,"داده شخصی"),P(p,"پشتیبان"),P(p,"خروجی")};Install(targets);File.WriteAllText(P(targets[0],".qm-test"),"test");return 0;}
 Installer();
#else
 if(args.Length>0&&args[0]=="--test-migrate"){Guard(File.Exists(P(here,".qm-test")),"فقط آزمون");Migrate(Load(),args[1]);return 0;}
 if(args.Length>0&&args[0]=="--test-uninstall"){Guard(File.Exists(P(here,".qm-test")),"فقط آزمون");Uninstall(Load(),false);return 0;}
 string mode=Path.GetFileNameWithoutExtension(Assembly.GetExecutingAssembly().Location).ToLowerInvariant();
 if(mode=="manage"||args.Contains("--manage")){
 var c=Load();if(Confirm("انتقال امن پایگاه و تنظیمات به مسیر تازه؟\nبرای دیدن گزینهٔ حذف، خیر را انتخاب کنید.")){var p=Choose("پوشهٔ مقصد","");if(p!=""){Migrate(c,p);Info("انتقال با پشتیبان و بررسی هش انجام شد.");}}
 else if(Confirm("حذف فایل‌های برنامه؟")){Uninstall(c,Confirm("پایگاه‌ها و تنظیمات شخصی نیز پس از پشتیبان‌گیری حذف شوند؟"));Info("حذف برنامه پایان یافت. فایل مدیریت و پشتیبان باقی می‌ماند.");}return 0;}
 string[] settings=Load();
 if(!File.Exists(P(settings[1],".quotamate"))&&!quiet){
 if(!Confirm("درایو یا پوشهٔ داده پیدا نشد. مسیر قبلی را دوباره وصل کنید. آیا می‌خواهید یک فضای موجود را انتخاب کنید؟"))return 1;
 var selected=Choose("پوشهٔ دادهٔ قبلی","");Guard(File.Exists(P(selected,".quotamate")),"دادهٔ قبلی پیدا نشد.");CheckDir(selected,0,false);settings[1]=selected;Save(here,settings);}
 Launch(settings,mode=="diagnose"||args.Contains("--test-diagnose"));
#endif
 return 0;
 }catch(Exception e){if(quiet&&Environment.GetEnvironmentVariable("QM_TEST")=="1")File.WriteAllText(P(Path.GetTempPath(),"quota-error.txt"),e.ToString());if(!quiet)Info("عملیات انجام نشد. مسیر، مجوز و فضای آزاد را بررسی کنید.\n"+e.Message);return 1;}
 }
}
