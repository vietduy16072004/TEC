using System;
using System.Windows.Forms;
class Fixture : Form {
 [STAThread] static void Main(){
 var form=new Fixture{Text="TEC navigation test",Width=480,Height=240};
 var button=new Button{Text="Folders",Font=new System.Drawing.Font("Arial",28),Dock=DockStyle.Fill};
 button.Click+=(s,e)=>button.Text="Archive";
 form.Controls.Add(button);
 var timer=new Timer{Interval=20000}; timer.Tick+=(s,e)=>form.Close();timer.Start();
 Application.Run(form);
 }
}
