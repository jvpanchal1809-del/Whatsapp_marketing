import { useState } from 'react'
import {
  ArrowRight, Building2, Check, Eye, EyeOff, KeyRound, LockKeyhole, Mail, Phone, UserRound,
} from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { getRoleHomePath } from '../auth/roleAccess'

const styles = {
  shell: 'grid h-screen overflow-hidden grid-cols-[minmax(420px,1fr)_minmax(480px,1fr)] bg-white text-[#1d2924] max-[820px]:grid-cols-[minmax(320px,.9fr)_minmax(420px,1.1fr)] max-[680px]:block max-[680px]:h-auto max-[680px]:min-h-screen max-[680px]:overflow-auto max-[680px]:bg-[#f7f9f8]',
  story: 'relative flex h-full flex-col justify-between overflow-hidden bg-[radial-gradient(ellipse_at_85%_87%,#167853_0,transparent_38%),linear-gradient(145deg,#102d26_2%,#153e30_58%,#165a3c_100%)] px-[clamp(28px,4vw,60px)] pt-6 pb-5 text-white max-[820px]:px-7 max-[680px]:hidden',
  brand: 'relative z-10 inline-flex w-fit font-[Manrope,sans-serif] text-[24px] leading-none font-extrabold tracking-[-.9px] text-[#20342a]',
  brandOnDark: 'text-white',
  storyCopy: 'relative z-10 my-auto mx-auto w-full max-w-[540px]',
  eyebrow: 'inline-flex items-center gap-2 text-[10px] font-bold tracking-[1.45px] text-[#b6d5c6]',
  eyebrowDot: 'size-[7px] rounded-full bg-[#8de0b0] shadow-[0_0_0_4px_#8de0b01c]',
  storyHeading: 'mt-4 mb-2.5 font-[Manrope,sans-serif] text-[clamp(30px,3.4vw,46px)] leading-[1.12] font-bold tracking-[-1.8px] max-[820px]:text-[34px]',
  storyDescription: 'm-0 max-w-[460px] text-sm leading-[1.6] text-[#c5d6cd]',
  steps: 'mt-6 grid gap-2',
  step: 'flex min-h-[52px] items-center gap-[14px] rounded-[10px] border border-[#ffffff1a] bg-[#ffffff09] px-[13px] py-2 backdrop-blur-[7px]',
  stepNumber: 'grid size-8 shrink-0 place-items-center rounded-[9px] border border-[#ffffff26] text-[10px] font-bold text-[#a6e2c1]',
  stepCopy: 'flex flex-1 flex-col gap-1',
  stepTitle: 'text-xs font-semibold text-[#f2f8f4]',
  stepDescription: 'text-[10px] text-[#bad1c5]',
  stepIcon: 'text-[#9ed5b7]',
  storyFooter: 'relative z-10 flex justify-between gap-[15px] text-[9px] text-[#b4cdbf] max-[820px]:flex-col max-[820px]:gap-[6px]',
  orbit: 'pointer-events-none absolute z-0 size-[420px] rounded-full border border-[#d5f4e012]',
  main: 'flex min-w-0 flex-col justify-center bg-white px-8 pt-12 pb-[22px] max-[820px]:px-6 max-[680px]:min-h-screen max-[680px]:justify-start max-[680px]:bg-[#f7f9f8] max-[680px]:px-5 max-[680px]:pt-[23px] max-[680px]:pb-5 max-[390px]:px-[13px]',
  mobileBrand: 'mb-[34px] mx-auto hidden w-full max-w-[410px] max-[680px]:block max-[680px]:mb-[34px] max-[390px]:mb-6',
  card: 'mx-auto w-full max-w-[410px] max-[680px]:rounded-xl max-[680px]:border max-[680px]:border-[#e9eeeb] max-[680px]:bg-white max-[680px]:p-[25px_22px] max-[680px]:shadow-[0_8px_24px_#1c362909] max-[390px]:p-[22px_17px]',
  formHeading: 'mb-[27px]',
  formKicker: 'text-[10px] font-bold tracking-[1.3px] text-[#0c9967]',
  formTitle: 'mt-[10px] mb-[7px] font-[Manrope,sans-serif] text-[28px] leading-[1.25] font-bold tracking-[-.9px] text-[#1c2b23] max-[680px]:text-[25px]',
  formDescription: 'm-0 text-xs leading-[1.6] text-[#77847c]',
  form: 'flex flex-col',
  field: 'mb-[15px]',
  label: 'mb-[7px] block text-[11px] font-semibold text-[#34443b]',
  inputWrap: 'flex h-11 items-center gap-[10px] rounded-[7px] border border-[#e4eae6] bg-white px-3 text-[#93a099] transition-[border-color,box-shadow] focus-within:border-[#51b88a] focus-within:shadow-[0_0_0_3px_#159c6c17]',
  input: 'h-full w-full min-w-0 border-0 bg-transparent text-xs text-[#25342b] outline-none placeholder:text-[#a4aea8]',
  iconButton: 'grid shrink-0 place-items-center rounded p-[3px] text-[#909d95] transition-colors hover:text-[#0b9162]',
  hint: 'mt-[-7px] mb-[13px] block text-[10px] text-[#8c9991]',
  formOptions: 'mb-[19px] mt-[-1px] flex items-center justify-between gap-3 max-[390px]:flex-col max-[390px]:items-start',
  checkbox: 'inline-flex cursor-pointer items-center gap-[7px] text-[10px] text-[#6f7e75]',
  checkboxInput: 'm-0 size-[14px] accent-[#0c9b69]',
  textButton: 'border-0 bg-transparent p-0 text-[10px] font-semibold text-[#07885c] hover:text-[#056d49] hover:underline',
  submitButton: 'mt-[3px] flex h-[45px] items-center justify-center gap-[9px] rounded-[7px] bg-[#0d9f6e] text-xs font-bold text-white shadow-[0_5px_12px_#087c561c] transition-[background-color,transform] hover:-translate-y-px hover:bg-[#087c56]',
  divider: 'my-[21px] flex items-center gap-3 text-[10px] text-[#9aa59f] before:h-px before:flex-1 before:bg-[#edf0ee] before:content-[\'\'] after:h-px after:flex-1 after:bg-[#edf0ee] after:content-[\'\']',
  facebookButton: 'flex h-[43px] items-center justify-center gap-[10px] rounded-[7px] border border-[#e4eae6] bg-white text-[11px] font-semibold text-[#3c4b42] transition-colors hover:border-[#c9d6ce] hover:bg-[#f9fbfa]',
  facebookMark: 'grid size-[17px] place-items-center rounded-full bg-[#1877f2] font-[Arial,sans-serif] text-[13px] font-bold text-white',
  feedback: 'mt-3 rounded-md border border-[#f1dfb8] bg-[#fffaf0] px-[11px] py-[10px] text-[10px] leading-[1.5] text-[#75541a]',
  switch: 'mt-[21px] text-center text-[11px] text-[#77847c]',
  switchLink: 'ml-[3px] font-bold text-[#07885c] hover:text-[#056d49] hover:underline',
  previewLink: 'mx-auto mt-[15px] flex w-fit items-center justify-center gap-[6px] text-[10px] text-[#687970] hover:text-[#056d49] hover:underline',
  terms: 'mt-[17px] text-center text-[9px] leading-[1.6] text-[#929e97]',
  previewNote: 'mt-[22px] text-center text-[9px] leading-[1.5] text-[#9aa49f]',
  mainFooter: 'mx-auto mt-7 text-center text-[9px] text-[#a1aaa5] max-[680px]:mt-auto max-[680px]:pt-[21px]',
}

function Brand({ onDark = false }) {
  return (
    <Link
      className={`${styles.brand} ${onDark ? styles.brandOnDark : ''}`}
      to="/login"
      aria-label="Gitakshmi home"
    >
      Gitakshmi
    </Link>
  )
}

function AuthLayout({ children, eyebrow, title, description }) {
  return (
    <main className={`${styles.shell} auth-page`}>
      <section className={styles.story} aria-label="About Gitakshmi">
        <Brand onDark />

        <div className={styles.storyCopy}>
          <span className={styles.eyebrow}>
            <span className={styles.eyebrowDot} aria-hidden="true" />
            YOUR BUSINESS, IN ONE PLACE
          </span>
          <h1 className={styles.storyHeading}>
            Every conversation.<br />A little more <em className="text-[#91dfb1] not-italic">growth.</em>
          </h1>
          <p className={styles.storyDescription}>
            Bring your WhatsApp conversations, customers, and campaigns together in one workspace.
          </p>

          <div className={styles.steps} aria-label="Getting started">
            <OnboardingStep number="01" title="Create your workspace" description="Set up your business account" complete />
            <OnboardingStep number="02" title="Connect WhatsApp" description="Use Meta Embedded Signup" />
            <OnboardingStep number="03" title="Start growing" description="Bring your team and customers together" />
          </div>
        </div>

        <footer className={styles.storyFooter}>
          <span>One workspace for the way you do business.</span>
          <span>© {new Date().getFullYear()} Gitakshmi</span>
        </footer>
        <span className={`${styles.orbit} right-[-275px] bottom-[-240px]`} aria-hidden="true" />
        <span className={`${styles.orbit} right-[-230px] bottom-[-195px]`} aria-hidden="true" />
      </section>

      <section className={styles.main}>
        <div className={styles.mobileBrand}><Brand /></div>
        <div className={styles.card}>
          <div className={styles.formHeading}>
            <span className={styles.formKicker}>{eyebrow}</span>
            <h2 className={styles.formTitle}>{title}</h2>
            <p className={styles.formDescription}>{description}</p>
          </div>
          {children}
        </div>
      </section>
    </main>
  )
}

function OnboardingStep({ number, title, description, complete = false }) {
  const Icon = complete ? Check : ArrowRight

  return (
    <div className={styles.step}>
      <span className={styles.stepNumber}>{number}</span>
      <span className={styles.stepCopy}>
        <strong className={styles.stepTitle}>{title}</strong>
        <small className={styles.stepDescription}>{description}</small>
      </span>
      <Icon className={styles.stepIcon} size={complete ? 16 : 15} aria-hidden="true" />
    </div>
  )
}

function AuthField({
  id, label, type, placeholder, autoComplete, icon: Icon, required = true, minLength,
  maxLength, hint, trailing,
}) {
  const hintId = hint ? `${id}-hint` : undefined

  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>{label}</label>
      <div className={styles.inputWrap}>
        <Icon size={17} aria-hidden="true" />
        <input
          className={styles.input}
          id={id}
          name={id}
          type={type}
          placeholder={placeholder}
          autoComplete={autoComplete}
          required={required}
          minLength={minLength}
          maxLength={maxLength}
          aria-describedby={hintId}
        />
        {trailing}
      </div>
      {hint && <span className={styles.hint} id={hintId}>{hint}</span>}
    </div>
  )
}

function PasswordToggle({ visible, onToggle }) {
  const Icon = visible ? EyeOff : Eye

  return (
    <button
      className={styles.iconButton}
      type="button"
      onClick={onToggle}
      aria-label={visible ? 'Hide password' : 'Show password'}
      aria-pressed={visible}
    >
      <Icon size={17} aria-hidden="true" />
    </button>
  )
}

function AuthForm({ isSignup }) {
  const [showPassword, setShowPassword] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [twoFactorChallenge, setTwoFactorChallenge] = useState(null)
  const [otpInput, setOtpInput] = useState('')
  const [useRecoveryMode, setUseRecoveryMode] = useState(false)
  const { signIn, verifyTwoFactorLogin, signUp } = useAuth()
  const navigate = useNavigate()

  function showUnavailableMessage(message) {
    setFeedback(message)
  }

  async function handleTwoFactorSubmit(event) {
    event.preventDefault()
    if (!twoFactorChallenge) return
    setFeedback('')
    setSubmitting(true)
    try {
      const user = await verifyTwoFactorLogin({
        challengeToken: twoFactorChallenge.challengeToken,
        code: useRecoveryMode ? undefined : otpInput.trim(),
        recoveryCode: useRecoveryMode ? otpInput.trim() : undefined,
      })
      navigate(getRoleHomePath(user.role), { replace: true })
    } catch (error) {
      setFeedback(error.response?.data?.message || 'Invalid verification code.')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setFeedback('')
    setSubmitting(true)

    const formData = new FormData(event.currentTarget)
    const formValues = Object.fromEntries(formData.entries())
    const credentials = isSignup
      ? {
          name: formValues.name,
          companyName: formValues.companyName,
          email: formValues.email,
          phone: formValues.phone,
          password: formValues.password,
        }
      : { email: formValues.email, password: formValues.password }

    try {
      const result = isSignup ? await signUp(credentials) : await signIn(credentials)
      if (result?.requiresTwoFactor) {
        setTwoFactorChallenge({ challengeToken: result.challengeToken, email: result.user?.email || formValues.email })
        setOtpInput('')
        return
      }
      navigate(getRoleHomePath(result.role), { replace: true })
    } catch (error) {
      setFeedback(error.response?.data?.message || 'Unable to authenticate. Check your connection and try again.')
    } finally {
      setSubmitting(false)
    }
  }

  if (twoFactorChallenge) {
    return (
      <form className={styles.form} onSubmit={handleTwoFactorSubmit} aria-busy={submitting}>
        <p className={styles.formDescription} style={{ marginBottom: 14 }}>
          Enter the {useRecoveryMode ? 'one-time backup recovery code' : '6-digit code from your authenticator app'} for <strong>{twoFactorChallenge.email}</strong>.
        </p>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="twoFactorCode">{useRecoveryMode ? 'Recovery code' : 'Authenticator code'}</label>
          <div className={styles.inputWrap}>
            <KeyRound size={17} aria-hidden="true" />
            <input
              id="twoFactorCode"
              className={styles.input}
              value={otpInput}
              onChange={(e) => setOtpInput(e.target.value)}
              placeholder={useRecoveryMode ? 'ABCD-EFGH' : '123456'}
              required
              autoFocus
            />
          </div>
        </div>
        <button className={styles.submitButton} type="submit" disabled={submitting}>
          {submitting ? 'Verifying…' : 'Verify & Sign in'} <ArrowRight size={17} aria-hidden="true" />
        </button>
        <div className={styles.formOptions} style={{ marginTop: 12, marginBottom: 0 }}>
          <button
            className={styles.textButton}
            type="button"
            onClick={() => { setUseRecoveryMode((v) => !v); setOtpInput(''); setFeedback('') }}
          >
            {useRecoveryMode ? 'Use 6-digit authenticator app instead' : 'Use a single-use recovery code'}
          </button>
          <button
            className={styles.textButton}
            type="button"
            onClick={() => { setTwoFactorChallenge(null); setOtpInput(''); setFeedback('') }}
          >
            Back to login
          </button>
        </div>
        {feedback && <p className={styles.feedback} role="alert">{feedback}</p>}
      </form>
    )
  }

  return (
    <form className={styles.form} onSubmit={handleSubmit} aria-busy={submitting}>
      {isSignup ? (
        <>
          <AuthField
            id="name"
            label="Full name"
            type="text"
            placeholder="Your name"
            autoComplete="name"
            icon={UserRound}
            maxLength={120}
          />
          <AuthField
            id="companyName"
            label="Company name"
            type="text"
            placeholder="Your business name"
            autoComplete="organization"
            icon={Building2}
            minLength={2}
            maxLength={120}
          />
          <AuthField
            id="email"
            label="Work email"
            type="email"
            placeholder="you@company.com"
            autoComplete="email"
            icon={Mail}
          />
          <AuthField
            id="phone"
            label="Phone number"
            type="tel"
            placeholder="+91 98765 43210"
            autoComplete="tel"
            icon={Phone}
            maxLength={32}
          />
          <AuthField
            id="password"
            label="Password"
            type={showPassword ? 'text' : 'password'}
            placeholder="Create a password"
            autoComplete="new-password"
            icon={LockKeyhole}
            minLength={8}
            maxLength={72}
            hint="Use at least 8 characters."
            trailing={<PasswordToggle visible={showPassword} onToggle={() => setShowPassword(!showPassword)} />}
          />
        </>
      ) : (
        <>
          <AuthField
            id="email"
            label="Email address"
            type="email"
            placeholder="you@company.com"
            autoComplete="email"
            icon={Mail}
          />
          <AuthField
            id="password"
            label="Password"
            type={showPassword ? 'text' : 'password'}
            placeholder="Enter your password"
            autoComplete="current-password"
            icon={LockKeyhole}
            trailing={<PasswordToggle visible={showPassword} onToggle={() => setShowPassword(!showPassword)} />}
          />
          <div className={styles.formOptions}>
            <label className={styles.checkbox}>
              <input className={styles.checkboxInput} type="checkbox" name="remember" />
              <span>Remember me</span>
            </label>
            <button className={styles.textButton} type="button" onClick={() => showUnavailableMessage('Password reset is not available yet.')}>
              Forgot password?
            </button>
          </div>
        </>
      )}

      <button className={styles.submitButton} type="submit" disabled={submitting}>
        {submitting ? 'Please wait…' : isSignup ? 'Create account' : 'Sign in'} <ArrowRight size={17} aria-hidden="true" />
      </button>

      {feedback && <p className={styles.feedback} role="alert">{feedback}</p>}

      <p className={styles.switch}>
        {isSignup ? 'Already have an account?' : 'New to Gitakshmi?'}{' '}
        <Link className={styles.switchLink} to={isSignup ? '/login' : '/signup'}>
          {isSignup ? 'Sign in' : 'Create an account'}
        </Link>
      </p>
      {isSignup && (
        <p className={styles.terms}>
          By creating an account, you agree to our Terms of Service and Privacy Policy.
        </p>
      )}
    </form>
  )
}

export function LoginPage() {
  return (
    <AuthLayout
      title="Sign in to your workspace"
    >
      <AuthForm isSignup={false} />
    </AuthLayout>
  )
}

export function SignupPage() {
  return (
    <AuthLayout
      eyebrow="GET STARTED"
      title="Create your account"
      description="Your business workspace starts with your owner account."
    >
      <AuthForm isSignup />
    </AuthLayout>
  )
}
