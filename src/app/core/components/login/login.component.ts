import { AfterViewInit, ChangeDetectorRef, Component, OnInit, ChangeDetectionStrategy } from "@angular/core";
import { Router } from "@angular/router";
import { MatDialog } from '@angular/material/dialog';
import {
  MatSnackBar,
  MatSnackBarHorizontalPosition,
  MatSnackBarVerticalPosition,
} from '@angular/material/snack-bar';
import { lastValueFrom, tap } from "rxjs";
import { AuthEmitters } from "../../emitters/auth.emitters";
import { AuthService } from "../../services/authentication/auth.service";
import { SystemImages } from "app/modules/settings/interface";
import { SettingConfigService } from "app/modules/settings/services/settings_configs.service";
import { ConfigService } from "app/app.service";
import { VersionService } from "app/shared/services/version.service";
import { UserActivityService } from "app/core/services/user-activity/user-activity.service";

@Component({
  standalone: false,
  selector: "app-login",
  templateUrl: "./login.component.html",
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ["./login.component.scss"],
})
export class LoginComponent implements OnInit, AfterViewInit {
  username?: string;
  password?: string;
  authenticated?: boolean;
  horizontalPosition: MatSnackBarHorizontalPosition = 'end';
  verticalPosition: MatSnackBarVerticalPosition = 'top';
  systemImages?: SystemImages;
  backgroundImageStyle: string = "url('../../../../../assets/images/auth-bg.png')";
  isLoading: boolean = false;
  SOFTWARE_VERSION: string = '';
  showPassword: boolean = false;
  showForgotPassword: boolean = false;
  forgotPasswordEmail?: string;
  forgotPasswordLoading: boolean = false;
  constructor(
    private authService: AuthService,
    private settingConfigService: SettingConfigService,
    private configService: ConfigService,
    private versionService: VersionService,
    private router: Router,
    private snackBar: MatSnackBar,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit() {
    this.loadSystemImages();
    AuthEmitters.authEmitter.subscribe((authenticated: boolean) => {
      this.authenticated = authenticated;
    })
    this.getSoftwareVersion();
  }

  ngAfterViewInit(){
    this.navigate();
  }

  get documentationUrl(){
    return this.configService.DOCUMENTATION_URL
  }

  
  
  async getSoftwareVersion(){
    this.versionService.getVersionService().subscribe({
      next: (value: any) => {
        this.SOFTWARE_VERSION = value;
      }
    })
  }

  navigate(){
    const access_expiry_token = localStorage.getItem('access_token_expiry');
    if (access_expiry_token){
      if (new Date().getTime()/1000 < parseFloat(access_expiry_token)){
        const current_route = localStorage.getItem("latest_route") || "/"
        const to_route = current_route === '/login' || current_route === 'login' ? '/': current_route
        this.router.navigate([to_route])
      } else {
        this.authService.logout()
      }
    }
  }

  onLogin(e: any){
    e?.preventDefault()
    e?.stopPropagation()
    let failed = true;

    if(this.username && this.password){
      this.isLoading = true
      this.authService.login(this.username, this.password).pipe(tap((response) =>{
        this.password = undefined;
      })).subscribe(
        {
          next: (response: any)=> {
            failed = false
            this.isLoading = false
            if (response?.access_token){
              this.username = undefined;
              this.navigate()
              this.snackBar.open("Successfully logged in", "close", {
                horizontalPosition: this.horizontalPosition,
                verticalPosition: this.verticalPosition,
                panelClass: 'snack-success',
                duration: 3 * 1000,
              })
            } else {
              this.snackBar.open("Login failed. Please try again.", "close", {
                horizontalPosition: this.horizontalPosition,
                verticalPosition: this.verticalPosition,
                duration: 4 * 1000,
              })
            }
          },
          error: (error: any) => {
              failed = false
              this.isLoading = false
              let message: string;
              if (error?.status === 0) {
                message = "Unable to reach the server. Check your connection and retry.";
              } else if (error?.status >= 500) {
                message = "Server error. Please try again later.";
              } else {
                // 400 / 401 — use the backend's detail message if available
                message = error?.error?.detail || "Invalid email or password.";
              }
              this.snackBar.open(message, "close", {
                horizontalPosition: this.horizontalPosition,
                verticalPosition: this.verticalPosition,
                duration: 5 * 1000,
              })
            },
            complete: () => {
              this.isLoading = false
              if(failed){
                this.snackBar.open("Login failed. Please try again.", "close", {
                  horizontalPosition: this.horizontalPosition,
                  verticalPosition: this.verticalPosition,
                  duration: 4 * 1000,
                })
              }
            }
        }
      )
    }
  }

  openForgotPassword(e?: Event){
    e?.preventDefault()
    e?.stopPropagation()
    this.forgotPasswordEmail = this.username;
    this.showForgotPassword = true;
  }

  closeForgotPassword(){
    this.showForgotPassword = false;
    this.forgotPasswordLoading = false;
  }

  onForgotPasswordSubmit(e?: Event){
    e?.preventDefault()
    e?.stopPropagation()

    if(!this.forgotPasswordEmail){
      this.snackBar.open("Please enter your email address.", "close", {
        horizontalPosition: this.horizontalPosition,
        verticalPosition: this.verticalPosition,
        duration: 4 * 1000,
      })
      return;
    }

    this.forgotPasswordLoading = true;
    this.authService.forgotPassword(this.forgotPasswordEmail).subscribe({
      next: () => {
        this.forgotPasswordLoading = false;
        this.showForgotPassword = false;
        this.snackBar.open("A password reset email has been sent. Please check your inbox.", "close", {
          horizontalPosition: this.horizontalPosition,
          verticalPosition: this.verticalPosition,
          panelClass: 'snack-success',
          duration: 6 * 1000,
        })
        // Settle this immediately - the HTTP callback fires outside anything
        // zoneless CD is notified about, so the modal/spinner would otherwise
        // stay on their stale value until some unrelated click forces a render.
        this.cdr.detectChanges();
      },
      error: (error: any) => {
        this.forgotPasswordLoading = false;
        const message = error?.status === 0
          ? "Unable to reach the server. Check your connection and retry."
          : (error?.error?.detail || "Could not send the reset email. Please try again.");
        this.snackBar.open(message, "close", {
          horizontalPosition: this.horizontalPosition,
          verticalPosition: this.verticalPosition,
          duration: 5 * 1000,
        })
        this.cdr.detectChanges();
      }
    })
  }

  loadSystemImages(){
    this.settingConfigService.getSystemImages().subscribe(
      {
        next: async (response: any) => {
          if(response?.data?.length > 0){
            this.systemImages = response?.data[0]
          }
          this.updateSystemImages()
          // Settle this immediately - otherwise the logo/background <img>
          // bindings stay on their stale (undefined/broken-looking) value
          // until some unrelated click forces a render.
          this.cdr.detectChanges();
        },
        error: (error) => {
          console.log("Failed to load system images")
        }
      }
    )
  }

  private updateSystemImages(){
    if(this.systemImages === null || this.systemImages?.favicon === null || !this.systemImages?.favicon){
      this.systemImages = {
        ...this.systemImages,
        favicon : '../../../../../assets/icons/favicon.ico'
      }
    }  else {
      this.systemImages = {
        ...this.systemImages,
        favicon: this.configService.BASE_URL+ this.systemImages?.favicon
      }
    }

    if(this.systemImages === null || this.systemImages?.logo === null || !this.systemImages?.logo){
      this.systemImages = {
        ...this.systemImages,
        logo: '../../../../assets/images/vman_logo.png'
      }
    } else {
      this.systemImages = {
        ...this.systemImages,
        logo: this.configService.BASE_URL+ this.systemImages?.logo
      }
    }

    if(this.systemImages === null || this.systemImages?.home_image === null || !this.systemImages?.home_image){
      this.systemImages = {
        ...this.systemImages,
        home_image: '../../../../../assets/images/auth-bg.png'
      }
    } else {
      this.systemImages = {
        ...this.systemImages,
        home_image: this.configService.BASE_URL + this.systemImages?.home_image
      }
    }

    this.backgroundImageStyle = `url('${this.systemImages?.home_image}')`;
  }

}
