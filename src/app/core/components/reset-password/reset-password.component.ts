import { Component, OnInit, ChangeDetectionStrategy } from "@angular/core";
import { ActivatedRoute, Router } from "@angular/router";
import {
  MatSnackBar,
  MatSnackBarHorizontalPosition,
  MatSnackBarVerticalPosition,
} from '@angular/material/snack-bar';
import { AuthService } from "../../services/authentication/auth.service";
import { ConfigService } from "app/app.service";

// Mirrors the backend's is_password_strong_enough (app/shared/configs/security.py):
// 8+ chars, upper, lower, digit, one of these special characters.
const SPECIAL_CHARACTERS = ['@', '#', '$', '%', '=', ':', '?', '.', '/', '|', '~', '>'];

@Component({
  standalone: false,
  selector: "app-reset-password",
  templateUrl: "./reset-password.component.html",
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ["./reset-password.component.scss"],
})
export class ResetPasswordComponent implements OnInit {
  token?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
  isLoading: boolean = false;
  showPassword: boolean = false;
  linkInvalid: boolean = false;
  horizontalPosition: MatSnackBarHorizontalPosition = 'end';
  verticalPosition: MatSnackBarVerticalPosition = 'top';

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private authService: AuthService,
    private snackBar: MatSnackBar,
    public configService: ConfigService,
  ) {}

  ngOnInit() {
    this.token = this.route.snapshot.queryParams['token'];
    this.email = this.route.snapshot.queryParams['email'];
    this.linkInvalid = !this.token || !this.email;
  }

  get documentationUrl(){
    return this.configService.DOCUMENTATION_URL
  }

  private isPasswordStrongEnough(password: string): boolean {
    if (password.length < 8) return false;
    if (!/[A-Z]/.test(password)) return false;
    if (!/[a-z]/.test(password)) return false;
    if (!/[0-9]/.test(password)) return false;
    if (![...password].some(ch => SPECIAL_CHARACTERS.includes(ch))) return false;
    return true;
  }

  onSubmit(e?: Event){
    e?.preventDefault()
    e?.stopPropagation()

    if (!this.token || !this.email) {
      this.snackBar.open("This reset link is invalid. Please request a new one.", "close", {
        horizontalPosition: this.horizontalPosition,
        verticalPosition: this.verticalPosition,
        duration: 5 * 1000,
      })
      return;
    }

    if (!this.password || !this.confirmPassword) {
      this.snackBar.open("Please enter and confirm your new password.", "close", {
        horizontalPosition: this.horizontalPosition,
        verticalPosition: this.verticalPosition,
        duration: 4 * 1000,
      })
      return;
    }

    if (this.password !== this.confirmPassword) {
      this.snackBar.open("Passwords do not match.", "close", {
        horizontalPosition: this.horizontalPosition,
        verticalPosition: this.verticalPosition,
        duration: 4 * 1000,
      })
      return;
    }

    if (!this.isPasswordStrongEnough(this.password)) {
      this.snackBar.open(
        "Password must be at least 8 characters and include an uppercase letter, a lowercase letter, a digit, and one of @ # $ % = : ? . / | ~ >",
        "close",
        {
          horizontalPosition: this.horizontalPosition,
          verticalPosition: this.verticalPosition,
          duration: 7 * 1000,
        }
      )
      return;
    }

    this.isLoading = true;
    this.authService.resetPassword(this.token, this.email, this.password).subscribe({
      next: () => {
        this.isLoading = false;
        this.snackBar.open("Your password has been reset. Please sign in.", "close", {
          horizontalPosition: this.horizontalPosition,
          verticalPosition: this.verticalPosition,
          panelClass: 'snack-success',
          duration: 5 * 1000,
        })
        this.router.navigate(['/login']);
      },
      error: (error: any) => {
        this.isLoading = false;
        const message = error?.status === 0
          ? "Unable to reach the server. Check your connection and retry."
          : (error?.error?.detail || "Could not reset your password. The link may have expired.");
        this.snackBar.open(message, "close", {
          horizontalPosition: this.horizontalPosition,
          verticalPosition: this.verticalPosition,
          duration: 6 * 1000,
        })
      }
    })
  }
}
