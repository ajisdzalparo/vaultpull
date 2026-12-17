using System;
using System.IO;
using System.Diagnostics;
using System.Drawing;
using System.Windows.Forms;
using System.Security.Cryptography;
using Microsoft.Win32;
using Microsoft.VisualBasic.FileIO;

internal static class VaultPullRemoval {
    const string RegistryPath = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\00f9e881-26ea-543e-a506-6b2babd9394c";
    static readonly string Folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Programs\vaultpull");
    static readonly string Uninstaller = Path.Combine(Folder, "Uninstall VaultPull.exe");
    static readonly string[] PortableHashes = {
        "B292A837538C889FD7E2F8AC321F6886C57FA8BF658AEA9ACB9AF0C45E475DD5",
        "7DDF16CAD4811EF437F8240AE4C4799ADC76D09AFEADD9832002FFC19072CCE9",
        "6C8A196D866BE331246C1AF5EDDACE38E9A20F52B335D6D594A383C9E8F204C6"
    };
    static bool IsLink(string path) {
        return (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0;
    }
    static string Installed() {
        using (var key = Registry.CurrentUser.OpenSubKey(RegistryPath)) {
            string exe = Path.Combine(Folder, "VaultPull.exe");
            if (key == null || !File.Exists(exe) || !File.Exists(Uninstaller) ||
                IsLink(Folder) || IsLink(exe) || IsLink(Uninstaller)) return null;
            string version = key.GetValue("DisplayVersion") as string;
            Version parsed;
            if (!Version.TryParse(version, out parsed) ||
                !String.Equals((string)key.GetValue("UninstallString"), "\"" + Uninstaller + "\" /currentuser", StringComparison.OrdinalIgnoreCase) ||
                !String.Equals((string)key.GetValue("DisplayName"), "VaultPull " + version, StringComparison.Ordinal)) return null;
            var info = FileVersionInfo.GetVersionInfo(exe);
            if (info.ProductName != "VaultPull" || info.ProductMajorPart != parsed.Major ||
                info.ProductMinorPart != parsed.Minor || info.ProductBuildPart != parsed.Build) return null;
            return version;
        }
    }
    static bool Portable(string file) {
        if (!File.Exists(file) || IsLink(file) || !String.Equals(Path.GetExtension(file),".exe",StringComparison.OrdinalIgnoreCase)) return false;
        using (var input = File.OpenRead(file))
        using (var sha = SHA256.Create()) {
            return Array.IndexOf(PortableHashes, BitConverter.ToString(sha.ComputeHash(input)).Replace("-","")) >= 0;
        }
    }
    static bool Confirm(Form owner, string text) {
        return MessageBox.Show(owner,text,"VaultPull",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)==DialogResult.Yes;
    }
    static bool Ready(Form owner) {
        if (Process.GetProcessesByName("VaultPull").Length==0) return true;
        MessageBox.Show(owner,"VaultPull masih berjalan. Tunggu backup selesai, lalu klik kanan ikon VaultPull di tray dan pilih Keluar (Quit). Setelah itu, coba lagi.");
        return false;
    }
    [STAThread]
    static int Main(string[] args) {
        // The diagnostic modes never open an uninstaller or move a file.
        if(args.Length>0) {
            if(args[0]=="--check-installed" && args.Length==2) return Installed()==args[1]?0:2;
            if(args[0]=="--check-portable" && args.Length==2) return Portable(args[1])?0:3;
            return 4;
        }
        Application.EnableVisualStyles();
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
        Application.ThreadException += (s,e)=>MessageBox.Show("Operasi gagal. Periksa izin dan file VaultPull.\n"+e.Exception.Message);
        var version=Installed();
        using(var form=new Form {Text="VaultPull | Uninstall",StartPosition=FormStartPosition.CenterScreen,ClientSize=new Size(500,260),FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,Font=new Font("Segoe UI",10),AutoScaleMode=AutoScaleMode.Dpi}) {
            var description=new Label{Left=20,Top=16,Width=460,Height=68,Text="Tutup VaultPull melalui menu Keluar di tray terlebih dahulu.\nVault, arsip backup dan Keychain tetap disimpan."};
            var installed=new Button{Left=20,Top=88,Width=460,Height=42,Enabled=version!=null,Text=version==null?"Instalasi Windows tidak terdeteksi":"Hapus instalasi VaultPull "+version};
            var portable=new Button{Left=20,Top=140,Width=460,Height=42,Text="Pilih VaultPull Portable 0.1.0 untuk dipindah ke Recycle Bin"};
            var cancel=new Button{Left=370,Top=204,Width=110,Height=36,Text="Batal",DialogResult=DialogResult.Cancel};
            form.CancelButton=cancel;
            form.Controls.AddRange(new Control[]{description,installed,portable,cancel});
            installed.Click+=(s,e)=>{
                if (!Ready(form) || !Confirm(form,"Buka uninstaller resmi VaultPull "+version+"?\n\n"+Folder)) return;
                if (version==null || Installed()!=version) {MessageBox.Show(form,"Instalasi berubah. Buka ulang alat ini.");return;}
                Process.Start(new ProcessStartInfo(Uninstaller,"/currentuser"){UseShellExecute=false,WorkingDirectory=Path.GetTempPath()});
                form.Close();
            };
            portable.Click+=(s,e)=>{
                using(var picker=new OpenFileDialog{Filter="VaultPull Portable (*.exe)|*.exe",CheckFileExists=true,Multiselect=false,DereferenceLinks=false}) {
                    if(picker.ShowDialog(form)!=DialogResult.OK)return;
                    var file=Path.GetFullPath(picker.FileName);
                    if(!Portable(file)){MessageBox.Show(form,"File tidak cocok dengan build portable VaultPull 0.1.0 yang dikenal.");return;}
                    if(!Ready(form)||!Confirm(form,"Pindahkan hanya file ini ke Recycle Bin?\n\n"+file))return;
                    if(!Portable(file))return;
                    FileSystem.DeleteFile(file,UIOption.AllDialogs,RecycleOption.SendToRecycleBin,UICancelOption.DoNothing);
                    if(!File.Exists(file))form.Close();
                }
            };
            form.ShowDialog();
        }
        return 0;
    }
}
